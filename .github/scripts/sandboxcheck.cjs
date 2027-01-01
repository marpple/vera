#!/usr/bin/env node
// Check each changed channel separately. A run before the merge is asked of a release, a promotion and a change to what
// is always risky; any other change runs at the next release of its channel, with or without a part that says so. A new
// experiment of the preview that is only seen may wait too, but only with a part that says so.
// Two parts may be left out. The Canary part, when every Canary file the pull request changes is the root file it also
// changes, byte for byte, or takes the same change as that root file (the same lines removed and added): the Stable part
// stands for it. A release's run, when its part names every pull request merged since the last release of its channel as
// one that ran before its merge ("Each ran: #12, #15").
// A promotion's run too, when it leaves the packaged preview as it was and its part names every pull request that changed
// the promoted experiments, each held for a run of the preview by this check before its merge ("Experiments ran: #12").
// A change that the dashboard's script decides alone needs no run at all, when a test draws the page on each side of
// it: its part names the test ("Page test: tests/hub-card.test.cjs"), and a release names such pull requests apart from
// the ones that ran ("Page tested: #14"). The check reads in the commits that the dashboard is all that changed of the
// channel, and that a test that draws it changed with it; whether one of the five points is what the page decides, a
// reviewer reads.
// A run may be one of several pull requests together: a commit that holds every change of this one in the channel, and
// more, counts when the part names the pull requests the rest belongs to ("Ran with: #12, #15").
// A release may name a run on a commit that holds its head's files but for the version: the release changes no other line.
// A Canary release may name, under its own run, the pull requests whose files both copies share as the ones the Stable
// release's run stands for ("Stable ran: #12, #15 on <hash>"). Each pull request since the last Canary release then stands on
// one line, and the commits have to show of each shared one that both copies took its change and that the Stable run held it.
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
const STABLE = { heading: "Sandbox run", root: "", paths: ["skills", "hooks"] };
const CANARY = { heading: "Canary sandbox run", root: "canary/", paths: ["canary/skills", "canary/hooks", "canary/.claude-plugin/plugin.json", "canary/.codex-plugin/plugin.json"],
  risky: ["canary/.codex-plugin/plugin.json"] }; // it keeps the hooks out of Codex, and Stable has none
const icase = (paths) => paths.map((path) => `:(icase)${path}`);
const watched = (channel) => icase(channel.paths);
// Where a copy holds its own version, by the file's path under the channel's root: the whole of VERSION and one line of
// the sync; in the preview also one line of each manifest and the version the packager writes into its three pages.
const NUMBER = "\\d+\\.\\d+\\.\\d+";
STABLE.versions = { "skills/hub/version": new RegExp(`^${NUMBER}(?=\\n?$)`), "skills/hub/templates/sync.cjs": new RegExp(`^const OWN_VERSION = "${NUMBER}";$`, "m") };
CANARY.versions = { ...STABLE.versions, ...Object.fromEntries(["claude", "codex"].map((client) => [`.${client}-plugin/plugin.json`, new RegExp(`^  "version": "${NUMBER}",?$`, "m")])),
  ...Object.fromEntries(["dashboard", "walkthrough", "doc"].map((page) => [`skills/hub/templates/${page}.html`, new RegExp(`<span>PREVIEW ${NUMBER}</span>`)])) };
// The files of each channel whose change always runs before the merge. It is a floor: the five points in AGENTS.md,
// "Check", are the whole rule, and the reviewer reads the rest.
const RISKY = ["hooks",
  ...["allow", "approval", "archive", "codereview", "compacted", "findhub", "mergecheck", "nested", "noprompt", "prune", "statecheck", "trimlog"].map((name) => `skills/hub/scripts/${name}.cjs`),
  ...["allow-list", "approvals", "cleanup", "code-review", "handover", "merging", "upgrade"].map((name) => `skills/hub/references/${name}.md`)];
// The preview's experiments and version: it changes in a promotion, in a Canary release and with a new experiment.
const PROFILE = "tools/canary/profile.json";
// All that a new experiment may change of the preview when its run waits for the release: the dashboard, a document's page,
// and of the dashboard's reference the one section that says what is seen, which also holds a few of the hub's steps. Its
// other sections are the hub's steps for an answer, a permission prompt and a queued merge.
const GUIDE = "canary/skills/hub/references/dashboard.md", SHOWS = "## What the page shows, and from which field\n";
const SEEN = ["canary/skills/hub/templates/dashboard.html", "canary/skills/hub/templates/doc.html", GUIDE];
const inWatched = (channel, file) => channel.paths.some((path) => {
  const lower = file.toLowerCase();
  return lower === path || lower.startsWith(path + "/");
});
const MAX_NAMED = 10;

// What this script takes from around it besides main's env: a git that runs in the folder it stands in, and whether GitHub
// Actions prints what it says. main sets both, so a test judges a repo of its own in its own process.
const gitHere = (args, options) => execFileSync("git", args, options);
let runGit = gitHere, inActions = false;
const git = (args, encoding = "utf8") => runGit(args, { encoding, stdio: ["ignore", "pipe", "pipe"], maxBuffer: 256 * 1024 * 1024 });
const has = (sha) => { try { git(["cat-file", "-e", `${sha}^{commit}`]); return true; } catch { return false; } };
// A commit the clone lacks is fetched from origin: a run on a commit later rebased away, or a head pushed after the
// workflow's own fetch.
const fetched = (sha) => {
  if (!has(sha)) { try { git(["fetch", "--no-tags", "--quiet", "origin", sha]); } catch { /* has() says */ } }
  return has(sha);
};
const forkPoint = (base, commit) => { try { return git(["merge-base", base, commit]).trim(); } catch { return ""; } };
// Without renames, so a file renamed away counts under its old name.
const changedFiles = (from, to, pathspecs) => git(["diff", "--name-only", "--no-renames", from, to, "--", ...pathspecs]).split("\n").filter(Boolean);
// True when the two commits or trees hold the same files under the watched folders.
const sameWatched = (a, b, channel) => {
  try { git(["diff", "--quiet", "--no-ext-diff", "--no-textconv", a, b, "--", ...watched(channel)]); return true; }
  catch (e) { if (e.status === 1) return false; throw e; }
};
// True when the two commits hold the same files under the watched folders but for the version each copy names: every
// file that differs is one that holds the version, as the same kind of file on both sides, and is the same text once
// that place is taken out. Read byte by byte, so no two files read alike that are not.
const sameButVersion = (a, b, channel) => changedFiles(a, b, watched(channel)).every((file) => {
  const place = channel.versions[file.toLowerCase().slice(channel.root.length)];
  const kind = (commit) => git(["ls-tree", commit, "--", file]).split(/\s/).slice(0, 2).join(" ");
  if (!place || !/^100\d{3} blob$/.test(kind(a)) || kind(a) !== kind(b)) return false;
  const text = (commit) => git(["show", `${commit}:${file}`], "latin1").replace(place, "");
  return text(a) === text(b);
});

// The tree the change from..to gives when it is laid onto the commit "onto", with the merge git's own rebase uses, or ""
// when it conflicts there in a file of the channel.
function laid(from, to, onto, channel) {
  let out;
  try { out = git(["merge-tree", "--write-tree", "--name-only", "--no-messages", "-z", `--merge-base=${from}`, onto, to]); }
  catch (e) {
    if (e.status !== 1 || !e.stdout) throw new Error(`git merge-tree failed; this check needs git 2.40 or newer. ${String(e.stderr || e.message).trim()}`);
    out = e.stdout;
  }
  const [tree, ...conflicted] = out.split("\0").filter(Boolean);
  return conflicted.some((file) => inWatched(channel, file)) ? "" : tree;
}

// Replays the named commit's change since it left the base branch onto the pull request's own fork point. "why" says why
// that does not give the head's files under the watched folders, or is "" when it does. A clean rebase or a merge of the
// base branch gives them; any change made after the run (a line moved, a space, a mode, a file renamed) does not. The
// run's commits are replayed as one change, so a rare rebase that git takes commit by commit (a file the run renamed and
// then added again) fails here and needs a new run.
//
// A run of a stacked pull request holds its parent's commits too. Once the parent merged as one squash commit, git may
// find a conflict between those commits and that one, though they say the same. So where the replay conflicts, it is done
// again without them: "without" names the last commit taken off. A commit is taken off only when all the run held up to
// it is on the head's fork point already, that is, when laying it there changes nothing. Several commits can be such an
// end (a chain of parents, or an own commit that takes a parent's line back): each that replays has to give the head's
// files, or a commit dropped after the run would pass.
function replays(base, ran, head, channel = STABLE) {
  const fromRan = forkPoint(base, ran);
  if (!fromRan) return { why: "it shares no history with the base branch." };
  const fromHead = forkPoint(base, head);
  const differs = { why: "its changes in this channel differ from this pull request's." };
  const whole = laid(fromRan, ran, fromHead, channel);
  if (whole) return sameWatched(whole, head, channel) ? { why: "" } : differs;
  let without = "";
  for (const end of git(["rev-list", "--first-parent", `${base}..${ran}`]).split("\n").filter(Boolean).slice(1)) {
    const from = forkPoint(base, end);
    const parent = from && laid(from, end, fromHead, channel);
    if (!parent || !sameWatched(parent, fromHead, channel)) continue;
    const own = laid(end, ran, fromHead, channel);
    if (!own) continue;
    if (!sameWatched(own, head, channel)) return differs;
    without = without || end;
  }
  return without ? { why: "", without } : { why: "its changes in this channel do not apply to this pull request's base without a conflict." };
}

// True when the commit the hub ran holds every change this pull request makes in the channel: laying the pull request's
// change since its fork point onto that commit changes nothing there, and conflicts with nothing. So each line the pull
// request adds or takes out is in that commit as the head has it; a line changed after the run, or one that another change
// in that commit rewrote, is not. What else the commit holds is not judged here: the part names whose it is.
function holds(base, ran, head, channel) {
  if (!forkPoint(base, ran)) return false;
  const tree = laid(forkPoint(base, head), head, ran, channel);
  return Boolean(tree) && sameWatched(tree, ran, channel);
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
const LATER = /^Run at release:(.*)$/;
const EACH = /^Each ran:(.*)$/;
const WITH = /^Ran with:(.*)$/;
const TRIED = /^Experiments ran:(.*)$/;
const DRAWN = /^Page test:(.*)$/;
const TESTED = /^Page tested:(.*)$/;
// What a reader sees of a line: no tag, no entity and no character that shows nothing.
const shownOf = (text) => text.replace(/<[^>]*>|&#?\w+;|\p{Default_Ignorable_Code_Point}/gu, "");
// Found also where another line would not be (indented, in another case, behind the marks of a list, a quote, a table, bold or
// code): the line only ever adds to what is asked.
const STABLE_RAN = { test: (text) => /^(?:\[x\]|[^\p{L}])*Stable\s+ran[*_~`]*:/iu.test(shownOf(text)) };
// The page whose script a test can run from data, by its path under a channel's root, and the helper that runs it.
const PAGE = "skills/hub/templates/dashboard.html", DRAWS = /require\((["'])\.\/page\.cjs\1\)/;
// The words the pull request template leaves on the line, for any change and for a new experiment.
const TEMPLATE_REASONS = ["what the release's run has to reach", "why none of the five points applies, and what the release's run has to look at"];
// The reason on a "Run at release:" line, or "" when it holds no word of its own that a reader sees.
const reasonOf = (text) => {
  const said = shownOf(text).replace(/\u2019/g, "'").toLowerCase();
  const own = TEMPLATE_REASONS.reduce((left, words) => left.replace(words, ""), said);
  return /[\p{L}\p{N}]/u.test(own) ? text.trim() : "";
};
const how = (section) => `Under "## Verification", add a "${section}" part: a line Ran on: <full 40-character hash> naming the commit of ` +
  "this pull request that the sandbox hub ran, then what the hub did and which cases the run did not reach. " +
  "See \"Trying a change in a real hub\" in tests/AGENTS.md. Without access to the sandbox repo, say so in that part: " +
  "a maintainer runs the hub and fills it in. A release whose every pull request since the last release of its channel ran before its merge names them " +
  "instead, on one line at the start of a line, outside a comment and a code block: \"Each ran: #<number>, #<number>\". " +
  "A promotion that leaves the packaged preview as it was names, in place of a run, the pull requests whose Canary part ran its experiments: \"Experiments ran: #<number>, #<number>\". " +
  "A change the dashboard's script decides alone, with a test that draws the page on each side of it, names the test in place of a run: \"Page test: tests/<file>.test.cjs\". " +
  "A run of several pull requests together names a commit that holds this one's changes, and the others on the next line: \"Ran with: #<number>, #<number>\". " +
  "A Canary release names, under its own run, the pull requests of files both copies share that the Stable release's run stands for: \"Stable ran: #<number>, #<number> on <full 40-character hash>\". " +
  "A change that needs no run before the merge needs no part, unless it adds a Canary experiment; in a part, the line \"Run at release: <reason>\" says what the release's run has to reach.";

// The change a pull request makes to one file, as the lines it takes out and adds in each place, in their order and
// without the line numbers; "" when git shows none (a binary file, a mode alone).
const hunks = (from, head, file) => {
  const text = git(["diff", "-U0", "--no-renames", "--no-ext-diff", "--no-textconv", "--no-color", from, head, "--", `:(literal)${file}`]);
  const start = text.search(/^@@ /m);
  return start < 0 ? "" : text.slice(start).replace(/^@@ .*$/gm, "@@");
};
// True when the pull request makes the same change to both files: each is a plain file of the same mode before and after,
// and the same lines go and come in the same places one after another. A file an experiment patches differs from the
// root's on other lines; where the patch touches a line the pull request changes, the lines that go or come differ.
const sameChange = (from, head, file, root) => {
  const kind = (commit, path) => git(["ls-tree", commit, "--", path]).split(/\s/).slice(0, 2).join(" ");
  if (![from, head].every((commit) => /^100\d{3} blob$/.test(kind(commit, file)) && kind(commit, file) === kind(commit, root))) return false;
  const change = hunks(from, head, file);
  return change !== "" && change === hunks(from, head, root);
};

// The mode and the content of a path in a commit, "" when it is not there.
const entry = (at, file) => git(["ls-tree", at, "--", file]).replace(/\t.*$/s, "");
const modeOf = (at, file) => entry(at, file).split(" ")[0], contentOf = (at, file) => entry(at, file).split(" ")[2];

// How the Canary files the pull request changes repeat the root files it also changes: "same" when each is, at its head,
// the root file of the same path, byte for byte, so that the run of the Stable part ran these bytes; "change" when each
// that is not takes the same change as its root file; "" when one does neither. The preview's manifest and its VERSION
// have no root file under the watched folders, and a change to the profile is a promotion or a release.
function repeatsRoot(files, stableFiles, from, head) {
  if (changedFiles(from, head, icase([PROFILE])).length) return "";
  let how = "same";
  for (const file of files) {
    const root = file.slice(CANARY.root.length);
    if (!stableFiles.includes(root)) return "";
    if (entry(head, file) === entry(head, root)) continue;
    if (!sameChange(from, head, file, root)) return "";
    how = "change";
  }
  return how;
}

// The sync and the preview's manifest for Codex hold the version in one line, which a release changes: true when that line is all a pull request changes in the file.
const versionLineOnly = (from, head, file) => {
  const lines = git(["diff", "-U0", from, head, "--", file]).split("\n").filter((l) => /^[+-](?![+-]{2} )/.test(l));
  return lines.length > 0 && lines.every((l) => /^[+-](?:const OWN_VERSION = "\d+\.\d+\.\d+";|  "version": "\d+\.\d+\.\d+",?)$/.test(l));
};

// The pull requests merged into this channel since its last release, by the number the squash merge leaves at the end
// of a subject, with the commits of each, and the subjects that end in none. null when no release is found.
function sinceRelease(channel, from) {
  const last = git(["log", "-1", "--format=%H", from, "--", `:(icase)${channel.paths[0]}/hub/VERSION`]).trim();
  if (!last) return null;
  const commits = git(["log", "--format=%H %s", `${last}..${from}`, "--", ...watched(channel)]).split("\n").filter(Boolean).map((l) => [l.slice(0, 40), l.slice(41)]);
  const subjects = commits.map(([, subject]) => subject);
  const numbered = subjects.map((s) => (s.match(/\(#(\d+)\)\s*$/) || [])[1]);
  const hashes = {};
  commits.forEach(([hash], i) => { if (numbered[i]) (hashes[numbered[i]] = hashes[numbered[i]] || []).push(hash); });
  return { numbers: [...new Set(numbered.filter(Boolean))], unnamed: subjects.filter((_, i) => !numbered[i]), hashes };
}

// Why the change from..head is not one that the dashboard's script decides alone and a test shows, or "" when it is. In
// this channel it changes the dashboard and no other file, and nothing of the preview's profile; and it changes a test
// file, the one named or any, that is there at the head, loads the helper that draws a page from data (tests/page.cjs)
// and names the dashboard, by its file or by the helper's name for it. That the test holds each side of the change is the reviewer's to read, as for any test.
function pageDecides(channel, from, head, named) {
  const files = changedFiles(from, head, watched(channel));
  const other = files.filter((file) => file !== channel.root + PAGE);
  if (!files.length || other.length) return `it changes more of this channel than ${channel.root + PAGE}${other.length ? ` (${other.slice(0, MAX_NAMED).join(", ")})` : ""}`;
  if (changedFiles(from, head, icase([PROFILE])).length) return `it changes ${PROFILE}: a new experiment says what the release's run has to look at`;
  if (named !== undefined && !/^tests\/[\w.-]+\.test\.cjs$/.test(named)) return "the line names no test file as tests/<file>.test.cjs";
  const tests = named === undefined ? changedFiles(from, head, [":(glob)tests/*.test.cjs"]) : changedFiles(from, head, [`:(literal)${named}`]);
  if (!tests.length) return named === undefined ? "it changes no test with the page" : `it does not change ${named}: a change the page decides comes with the test of each side of it`;
  const draws = tests.some((file) => {
    let text;
    try { text = git(["show", `${head}:${file}`]); } catch { return false; }
    return DRAWS.test(text) && /dashboard\.html|\bDASHBOARDS?\b/.test(text);
  });
  return draws ? "" : `${named === undefined ? "no test it changes" : named} ${named === undefined ? "draws" : "does not draw"} the page with tests/page.cjs${named === undefined ? "" : ", or is not there at the head"}`;
}

// Why the "Page tested:" line of a release may not name this pull request ("#12"), or "" when the commits bear it out.
const notDrawn = (channel, since, n) => (since.hashes[n.slice(1)] || [null])
  .map((hash) => (hash ? pageDecides(channel, `${hash}^`, hash) : "it merged nothing into this channel since its last release")).find(Boolean) || "";

// The places of a root file that a merged commit changed and the preview's copy did not take, each as its lines: a commit that
// leaves the two copies equal, changes both the same way, or gives both one mode and no other text, has none. null when git
// shows no lines of the change.
const inStableAlone = (commit, root) => {
  const before = `${commit}^`, file = CANARY.root + root;
  if (entry(commit, root) === entry(commit, file) || sameChange(before, commit, file, root)) return [];
  if (contentOf(before, root) === contentOf(commit, root) && modeOf(commit, root) === modeOf(commit, file)) return [];
  const places = (path) => hunks(before, commit, path).split(/^@@\n/m).filter(Boolean);
  const mine = places(root);
  if (!mine.length) return null;
  for (const place of places(file)) { const at = mine.indexOf(place); if (at >= 0) mine.splice(at, 1); }
  return mine;
};
// Whether the Stable release still held a pull request's change to one root file as the preview has it: the run's file is
// the preview's now, or no commit between the two undid a line of the change in Stable alone, by taking out a line it added
// or bringing back one it took out. The commits are read, not the files at the end: a file does not say which of two equal
// lines is whose; a mode it does say. Where git shows no lines of a change (a binary file, a mode), any later change in Stable
// alone counts. "" when it held it, else why not.
// Three histories pass unseen, each rarer than a check of it is worth:
// - Stable alone puts the lines a pull request moved in a third order: git may name none of the moved ones. Refusing every later
//   move in Stable alone would catch it, and would refuse each move that has nothing to do with the pull request.
// - One commit takes equal lines out at different places of the two copies. The packager builds the preview's copy from the root
//   file, and the tests refuse any other copy, so this takes a patch made for it.
// - A merge commit that drops the change: `git log` with a path can leave it out. main takes squash merges only.
function takenBack(commit, stable, release, head, root) {
  const file = CANARY.root + root, set = modeOf(commit, root), held = modeOf(release, root);
  if (entry(stable, root) === entry(head, file)) return "";
  if (set && set !== modeOf(`${commit}^`, root) && !["", set, modeOf(release, file)].includes(held)) return `the Stable release no longer had the file mode it set on ${root}`;
  const lines = (from, to) => hunks(from, to, root).split("\n").filter((l) => /^[+-]/.test(l));
  // Both ways: of two lines that changed places git names one as moved, and on the way back it can name the other.
  const undoes = new Set([...lines(commit, `${commit}^`), ...lines(`${commit}^`, commit).map((l) => (l[0] === "+" ? "-" : "+") + l.slice(1))]);
  for (const later of git(["log", "--format=%H", `${commit}..${release}`, "--", `:(literal)${root}`]).split("\n").filter(Boolean)) {
    const alone = inStableAlone(later, root), by = `commit ${later.slice(0, 10)}`;
    if (alone && !alone.length) continue;
    if (!set && !modeOf(`${later}^`, root)) return `${by} brought ${root} back in Stable's copy`;
    if (!alone || !undoes.size) return `${by} changed ${root} and not the preview's copy the same way, and git shows no lines to tell whether that took its change back`;
    if (alone.some((place) => place.split("\n").some((l) => undoes.has(l)))) return `${by} took back a line like one it changed in ${root}, and did not change the preview's copy the same way`;
  }
  return "";
}

// Why the Stable run on this commit does not stand for a merged pull request in a Canary release, or "" when it does. All of it
// is read from the commits: both copies took the same change, as repeatsRoot asks of one pull request; nothing of what makes
// the preview differ changed with it (the profile, a patch, the packager); and the run held it: it merged before the Stable
// release the run belongs to, and nothing took it back in Stable alone.
function notShared(commit, stable, release, head) {
  const before = `${commit}^`;
  const own = changedFiles(before, commit, icase(["tools/canary", "tools/package-canary.cjs"]));
  if (own.length) return `it changes ${own.slice(0, MAX_NAMED).join(", ")}, which is the preview's alone`;
  const files = changedFiles(before, commit, watched(CANARY)), roots = changedFiles(before, commit, watched(STABLE));
  const differs = files.filter((file) => !repeatsRoot([file], roots, before, commit));
  if (differs.length) return `${differs.slice(0, MAX_NAMED).join(", ")} is not the root file it also changes, nor changed by the same lines as that file`;
  if (forkPoint(commit, release) !== commit) return "it merged after the Stable release that commit belongs to";
  return files.map((file) => takenBack(commit, stable, release, head, file.slice(CANARY.root.length))).filter(Boolean).slice(0, MAX_NAMED).join("; ");
}

// How the part of a Canary release that names a Stable run accounts for each pull request since the last Canary release:
// { why } when it does not, else what stands for which. The commit has to be one a Stable release's own run may name: it
// holds the files of a Stable release this branch holds, but for the version. The check reads no body, so that a hub ran
// there, and what it reached, a reader checks.
function sharedRun(from, head, said, runs) {
  const since = sinceRelease(CANARY, from);
  const run = "Take the \"Stable ran:\" line out, have the preview's own run reach every change since the last release, and name that run with a line Ran on: <full 40-character hash>.";
  if (!since) return { why: `No earlier release of this channel is in the history, so there is nothing to read the line against. ${run}` };
  if (since.unnamed.length) return { why: `The line needs every change since the last release to be a pull request, and ${since.unnamed.length} commit(s) name none: ${since.unnamed.slice(0, MAX_NAMED).join("; ")}. ${run}` };
  const on = (line) => said.map((l) => l.text.match(line)).filter(Boolean).map((m) => m[1]);
  const numbers = (texts) => texts.join(" ").match(/#\d+/g) || [];
  const stood = numbers(runs), own = numbers(on(WITH)), each = numbers(on(EACH)), drawn = numbers(on(TESTED));
  const all = [...stood, ...own, ...each, ...drawn];
  const some = (list) => [...new Set(list)].slice(0, MAX_NAMED).join(", ");
  const twice = all.filter((n, i) => all.indexOf(n) !== i);
  if (twice.length) return { why: `Its lines name ${some(twice)} more than once. Name each pull request on one line: the one that says what stands for it.` };
  const other = all.filter((n) => !since.hashes[n.slice(1)]);
  if (other.length) return { why: `Its lines name ${some(other)}, which merged nothing into this channel since its last release. Take the number out.` };
  for (const n of drawn) {
    const why = notDrawn(CANARY, since, n);
    if (why) return { why: `Its "Page tested:" line names ${n}, which is no change that the page's script decides alone with a test of it: ${why}. Name it on another line.` };
  }
  const releases = git(["log", "--format=%H", from, "--", ":(icase)skills/hub/VERSION"]).split("\n").filter(Boolean);
  for (const text of runs) {
    const shas = text.match(/\b[0-9a-f]{40}\b/gi) || [], mine = numbers([text]);
    if (shas.length !== 1 || !mine.length) return { why: "A line of the Stable run has to read \"Stable ran: #<number>, #<number> on <full 40-character hash>\", with one commit." };
    const sha = shas[0].toLowerCase();
    if (!fetched(sha)) return { why: `The Stable run's commit ${sha} is not found. Push the commit the Stable hub ran before you name it.` };
    const release = releases.find((commit) => sameButVersion(sha, commit, STABLE));
    if (!release) return { why: `${sha} is the run of no Stable release: none that this branch holds has the files of that commit but for the version. Name the commit the Stable release names on its own Ran on: line, once that release merged and this branch holds it.` };
    const refused = mine.map((n) => [n, since.hashes[n.slice(1)].map((commit) => notShared(commit, sha, release, head)).find(Boolean)]).filter(([, why]) => why);
    if (refused.length) return { why: `${refused.map(([n, why]) => `The Stable run on ${sha} does not stand for ${n}: ${why}.`).join(" ")} Have the preview's own run reach what is refused, and name it under that run on "Ran with: ${refused.map(([n]) => n).join(", ")}".` };
  }
  const left = since.numbers.map((n) => `#${n}`).filter((n) => !all.includes(n));
  if (left.length) return { why: `Its part names ${left.join(", ")} nowhere, merged into this channel since its last release. Name each one on one line: "Stable ran:" when the Stable run stands for it, "Ran with:" when the preview's own run reached it, "Each ran:" when it ran before its merge, "Page tested:" when a page test showed it.` };
  const parts = [[own, "its own run for"], [each, "a run before the merge for"], [drawn, "a page test for"]].filter(([list]) => list.length).map(([list, what]) => `${what} ${list.join(", ")}`);
  return { why: "", says: ` ${runs.map((text) => `The Stable run on ${text.match(/\b[0-9a-f]{40}\b/i)[0].toLowerCase()} stands for ${numbers([text]).join(", ")}`).join("; ")}${parts.length ? `; ${parts.join("; ")}` : ""}: each pull request since the last release of this channel is named. ` +
    "A reader checks that a Stable hub ran there and what it reached, and that the preview's own run reached its experiments, its command, its hook, its hub folder and the version its pages show." };
}

function main(env, say, askGit = gitHere) {
  runGit = askGit;
  inActions = Boolean(env.GITHUB_ACTIONS);
  const { BASE_SHA = "", HEAD_SHA = "" } = env;
  if (!BASE_SHA || !HEAD_SHA) return fail(say, "BASE_SHA and HEAD_SHA must name the pull request's base and head.");
  for (const sha of [BASE_SHA, HEAD_SHA]) if (!fetched(sha)) return fail(say, `${sha} is not in this clone, and origin does not give it.`);
  const from = forkPoint(BASE_SHA, HEAD_SHA);
  if (!from) return fail(say, "The pull request's head shares no history with its base.");
  const changes = [STABLE, CANARY].map((channel) => ({
    channel,
    files: changedFiles(from, HEAD_SHA, watched(channel)),
  })).filter(({ files }) => files.length);
  if (!changes.length) {
    say("Neither installed runtime changed: no sandbox run is needed.");
    return 0;
  }
  let body;
  try { body = bodyOf(env); } catch (e) { return fail(say, `The body cannot be read: ${e.message}`); }
  let result = 0;
  const stable = changes.find((c) => c.channel === STABLE);
  for (const { channel, files } of changes) {
    const repeats = channel === CANARY && stable && !part(body, CANARY) ? repeatsRoot(files, stable.files, from, HEAD_SHA) : "";
    if (repeats) {
      say(`This pull request changes ${files.length} file(s) of the packaged preview, each ${repeats === "same" ? "the same as the root file it changes" : "the same as the root file it changes or changed by the same lines as that file"}: "### ${STABLE.heading}" stands for them${result ? " once it passes" : ""}.`);
      continue;
    }
    if (checkRun(channel, files, BASE_SHA, HEAD_SHA, body, say, from)) result = 1;
  }
  return result;
}

// The profile before and after, or null when a side cannot be read, names an experiment twice or holds a name the packager refuses.
function profiles(from, head) {
  const read = (commit) => { try { return JSON.parse(git(["show", `${commit}:${PROFILE}`])); } catch { return null; } };
  const sides = [read(from), read(head)];
  return sides.every((p) => p && Array.isArray(p.features) && p.features.every((name) => typeof name === "string" && /^[a-z][a-z0-9-]*$/.test(name)) && new Set(p.features).size === p.features.length) ? sides : null;
}

// The names this pull request adds to the profile, when adding them is all it does there: the version, any other key and
// the names it held stay, in their order. Else none.
function added(from, head) {
  const [was, is] = profiles(from, head) || [];
  if (!was) return [];
  const kept = { ...is, features: is.features.filter((name) => was.features.includes(name)) };
  return JSON.stringify(kept) === JSON.stringify(was) ? is.features.filter((name) => !was.features.includes(name)) : [];
}

// The names this pull request takes out of the profile, when taking them out is all it does there. Else none.
function removed(from, head) {
  const [was, is] = profiles(from, head) || [];
  if (!was) return [];
  const kept = { ...was, features: was.features.filter((name) => is.features.includes(name)) };
  return JSON.stringify(kept) === JSON.stringify(is) ? was.features.filter((name) => !is.features.includes(name)) : [];
}

const patchOf = (name) => `tools/canary/${name}.patch`;
// The lines an experiment's patch adds and takes out, with the files it names: what the experiment is. The lines around
// them and their numbers change whenever the root file does, and say nothing of it. "" where the commit has no such file.
const ownLines = (commit, name) => { try { return git(["show", `${commit}:${patchOf(name)}`]).split("\n").filter((l) => /^[+-]/.test(l)).join("\n"); } catch { return ""; } };

// True when this check, as it stands, held the commit of a merged pull request until its Canary part named a run: it
// changed the packaged preview with a new experiment that is more than seen or with a file that is always risky, was no
// release, and its Canary files did not repeat the root files, for which the Stable part may have stood.
function heldForPreview(commit) {
  try {
    const before = `${commit}^`, files = changedFiles(before, commit, watched(CANARY));
    if (!files.length || files.some((file) => file.toLowerCase() === "canary/skills/hub/version")) return false;
    return Boolean(mustRun(CANARY, false, before, commit)) && !repeatsRoot(files, changedFiles(before, commit, watched(STABLE)), before, commit);
  } catch { return false; } // a commit without a parent
}

// Why the line "Experiments ran:" does not stand for the run of this pull request, or "" with the experiments and pull
// requests it stood for. It stands for a promotion that moves into Stable what the preview already ran: the profile
// only loses names, each with its patch; the packaged preview is as it was, so that it is still the one that ran; no file
// that is always risky changes; and of each experiment, every commit of the base branch that changed its own lines since
// its patch was added is a pull request the line names, which this check held for a run of the preview. The check reads
// no body: that the run was written up it knows from its own rule, which held that merge until a part named a commit.
function experimentsRan(from, head, numbers) {
  const names = removed(from, head);
  if (!names.length) return { why: `it is for a promotion, and this pull request does more or other to ${PROFILE} than take experiments out` };
  const preview = changedFiles(from, head, watched(CANARY));
  if (preview.length) return { why: `it is for a promotion that leaves the packaged preview as it was, and this one changes ${preview.slice(0, MAX_NAMED).join(", ")}` };
  const risky = changedFiles(from, head, icase(RISKY));
  if (risky.length) return { why: `this promotion changes what is always risky (${risky.slice(0, MAX_NAMED).join(", ")})` };
  const stood = new Set();
  for (const name of names) {
    const file = patchOf(name);
    if (changedFiles(from, head, [`:(literal)${file}`]).length !== 1 || ownLines(head, name)) return { why: `the patch of ${name} (${file}) is not taken out with its name` };
    const start = git(["log", "-1", "--diff-filter=A", "--format=%H", from, "--", file]).trim();
    const log = git(["log", "--format=%H %s", from, "--", file]).split("\n").filter(Boolean).map((l) => [l.slice(0, 40), l.slice(41)]);
    const since = log.slice(0, log.findIndex(([hash]) => hash === start) + 1);
    if (!start || !since.length) return { why: `the history does not show when ${file} was added` };
    for (const [hash, subject] of since) {
      if (hash !== start && ownLines(hash, name) === ownLines(`${hash}^`, name)) continue;
      const number = (subject.match(/\(#(\d+)\)\s*$/) || [])[1];
      if (!number) return { why: `a commit that changed the experiment ${name} is no pull request: ${subject}` };
      if (!numbers.includes(`#${number}`)) return { why: `it leaves out #${number}, which changed the experiment ${name}` };
      if (!heldForPreview(hash)) return { why: `#${number}, which changed the experiment ${name}, is no pull request this check held for a run of the preview before its merge, so the history cannot show that it ran` };
      stood.add(`#${number}`);
    }
  }
  const other = numbers.filter((n) => !stood.has(n));
  if (other.length) return { why: `it names ${other.slice(0, MAX_NAMED).join(", ")}, which changed no experiment this pull request promotes` };
  return { why: "", names, ran: [...stood] };
}

// The new experiments of a pull request that does nothing but add them and changes only what is seen of the preview, or
// none. A change to Stable beside them may be a promotion taken back, so it keeps the run.
function onlySeen(from, head) {
  if (changedFiles(from, head, icase([PROFILE])).join() !== PROFILE || changedFiles(from, head, watched(STABLE)).length) return [];
  const files = changedFiles(from, head, watched(CANARY));
  // The reference with that section left at its heading. One that a side lacks is that side's own hash: the two differ.
  const steps = (commit) => {
    try { return git(["show", `${commit}:${GUIDE}`]).split(/^(?=##? )/m).map((text) => (text.startsWith(SHOWS) ? SHOWS : text)).join(""); }
    catch { return commit; }
  };
  if (files.includes(GUIDE) && steps(from) !== steps(head)) return [];
  return files.every((file) => SEEN.includes(file)) ? added(from, head) : [];
}

// Why this pull request may not put its run in this channel off to the release, or "" when it may.
function mustRun(channel, release, from, head) {
  if (release) return "a release always runs its own files";
  if (changedFiles(from, head, icase([PROFILE])).length && !onlySeen(from, head).length)
    return `a change to ${PROFILE} is a promotion or a release, unless all it does is add an experiment and the pull request changes nothing else of a runtime than ${SEEN.join(", ")}, and of the last only the section "${SHOWS.slice(3, -1)}"`;
  const risky = changedFiles(from, head, icase([...RISKY.map((path) => channel.root + path), ...(channel.risky || [])]));
  return risky.length ? `it changes what is always risky (${risky.join(", ")})` : "";
}

function checkRun(channel, files, BASE_SHA, HEAD_SHA, body, say, from) {
  const section = `### ${channel.heading}`;
  const changed = `This pull request changes ${files.length} file(s): ${files.join(", ")}.`;
  const release = files.some((file) => file.toLowerCase() === channel.paths[0] + "/hub/version");
  const lines = part(body, channel);
  if (!lines) {
    const why = mustRun(channel, release, from, HEAD_SHA);
    if (why) return fail(say, `${changed} It needs a run before the merge: ${why}. Its body has no "${section}" part. ${how(section)}`);
    const seen = onlySeen(from, HEAD_SHA);
    if (seen.length) return fail(say, `${changed} It adds an experiment that is only seen (${seen.join(", ")}). Its run may wait for the next release of this channel, but not in silence, and its body has no "${section}" part. ` +
      `Under "## Verification", add that part with one line, Run at release: <reason>, that says why none of the five points in AGENTS.md, "Check", applies and what the release's run has to look at. Where one of them applies, or in doubt, run a real hub before the merge and name the run there with a line Ran on: <full 40-character hash>.`);
    say(`${changed} None of them is on the list of what always runs before the merge, and its body names no run: the run waits for the next release of this channel. Run it before the merge all the same when one of the five points in AGENTS.md, "Check", applies.`);
    return 0;
  }
  const said = lines.filter((l) => !l.code);
  const each = said.map((l) => l.text.match(EACH)).filter(Boolean).map((m) => m[1]);
  const tested = said.map((l) => l.text.match(TESTED)).filter(Boolean).map((m) => m[1]);
  let shared = "";
  // In a Canary release also in a code block, where a reader sees the line as well.
  const runs = (release && channel === CANARY ? lines : said).map((l) => l.text).filter(STABLE_RAN.test);
  if (runs.length) {
    if (channel !== CANARY || !release) return fail(say, `${changed} "Stable ran:" is a line of a Canary release, in its "### ${CANARY.heading}" part. Take it out here, and name the run of this pull request with a line Ran on: <full 40-character hash>.`);
    if (!said.some((l) => RAN.test(l.text))) return fail(say, `${changed} "Stable ran:" stands beside the preview's own run, never in its place: only a run of the preview shows its experiments, its command, its hook and its hub folder. Run the preview's hub on the release and name the run with a line Ran on: <full 40-character hash>.`);
    const { why, says } = sharedRun(from, HEAD_SHA, said, runs);
    if (why) return fail(say, `${changed} It names a Stable run. ${why}`);
    shared = says;
  }
  if (release && (each.length || tested.length) && !said.some((l) => /^\s*Ran on:/i.test(l.text))) {
    // Only a release that changes nothing but its version: a file of the runtime it changes has run in no pull request.
    const own = files.filter((file) => ![`${channel.paths[0]}/hub/version`, `${channel.root}.claude-plugin/plugin.json`].includes(file.toLowerCase())
      && !([`${channel.paths[0]}/hub/templates/sync.cjs`, `${channel.root}.codex-plugin/plugin.json`].includes(file.toLowerCase()) && versionLineOnly(from, HEAD_SHA, file)));
    if (own.length) return fail(say, `${changed} "Each ran:" is for a release that changes only its version, and this one changes ${own.slice(0, MAX_NAMED).join(", ")}. Run a real hub on the release and name the run with a line Ran on: <full 40-character hash>.`);
    const since = sinceRelease(channel, from);
    if (!since) return fail(say, `${changed} No earlier release of this channel is in the history, so "Each ran:" has nothing to be read against. Run a real hub on the release and name the run with a line Ran on: <full 40-character hash>.`);
    if (since.unnamed.length) return fail(say, `${changed} "Each ran:" needs every change since the last release to be a pull request, and ${since.unnamed.length} commit(s) name none: ${since.unnamed.slice(0, MAX_NAMED).join("; ")}. Run a real hub on the release and name the run with a line Ran on: <full 40-character hash>.`);
    const named = new Set(each.join(" ").match(/#\d+/g) || []);
    // The ones the release names as shown by a page test, which the commits have to bear out. One that also ran needs none.
    const drawn = [...new Set(tested.join(" ").match(/#\d+/g) || [])].filter((n) => !named.has(n));
    for (const n of drawn) {
      const why = notDrawn(channel, since, n);
      if (why) return fail(say, `${changed} Its "Page tested:" line names ${n}, which is no change that the page's script decides alone with a test of it: ${why}. Name it on "Each ran:" when it ran before its merge; else run a real hub on the release and name the run with a line Ran on: <full 40-character hash>.`);
    }
    const left = since.numbers.filter((n) => !named.has(`#${n}`) && !drawn.includes(`#${n}`));
    if (left.length) return fail(say, `${changed} Its ${tested.length ? "\"Each ran:\" and \"Page tested:\" lines leave" : "\"Each ran:\" line leaves"} out ${left.map((n) => `#${n}`).join(", ")}, merged into this channel since its last release. Name each one that ran before its merge; when one did not, run a real hub on the release and name the run with a line Ran on: <full 40-character hash>.`);
    const ran = since.numbers.length - drawn.length;
    say(`${changed} Its "${section}" names each of the ${ran} pull request(s) merged into this channel since its last release as run before its merge${drawn.length ? `, and ${drawn.join(", ")} as changes the page's script decides alone, each with a test that draws the page` : ""}: passed. A reader checks each of them.`);
    return 0;
  }
  const tried = said.map((l) => l.text.match(TRIED)).filter(Boolean).map((m) => m[1]);
  if (!release && tried.length && !said.some((l) => /^\s*Ran on:/i.test(l.text))) {
    const run = "Run a real hub on the promotion and name the run with a line Ran on: <full 40-character hash>.";
    if (channel !== STABLE) return fail(say, `${changed} "Experiments ran:" is a line of "### ${STABLE.heading}": a promotion that needs no run changes nothing of the packaged preview. ${run}`);
    const { why, names, ran } = experimentsRan(from, HEAD_SHA, [...new Set(tried.join(" ").match(/#\d+/g) || [])]);
    if (why) return fail(say, `${changed} Its "Experiments ran:" line does not stand for a run: ${why}. ${run}`);
    say(`${changed} It promotes ${names.join(", ")} and leaves the packaged preview as it was, and its "${section}" names every pull request that changed ${names.length > 1 ? "those experiments" : "that experiment"} (${ran.join(", ")}), each held for a run of the preview before its merge: passed. ` +
      "A reader checks each of those runs, and that the tests of what was promoted run both copies.");
    return 0;
  }
  const shown = said.map((l) => l.text.match(DRAWN)).filter(Boolean).map((m) => m[1].replace(/`/g, "").trim());
  if (!release && shown.length && !said.some((l) => /^\s*Ran on:/i.test(l.text))) {
    const why = mustRun(channel, release, from, HEAD_SHA);
    if (why) return fail(say, `${changed} A page test does not stand for its run: ${why}. Run a real hub on it before the merge, and name the run in that part with a line Ran on: <full 40-character hash> (tests/AGENTS.md, "Trying a change in a real hub").`);
    const whys = shown.map((name) => pageDecides(channel, from, HEAD_SHA, name));
    const held = shown.find((_, k) => !whys[k]);
    if (!held) return fail(say, `${changed} Its "Page test:" line does not show a change that the page's script decides alone: ${whys[0]}. Name the test that draws the page on each side of the change (tests/AGENTS.md, "A test that draws the page"), or take the line out: the run then waits for the release.`);
    say(`${changed} Its "${section}" says that the page's script decides the change alone, and names a test that draws the page, ${held}: no run is needed, before the merge or at the release. ` +
      "The check saw that the page is all that changes here and that the test changed with it: a reviewer checks the change against the five points in AGENTS.md, \"Check\", and that the test holds each side of it.");
    return 0;
  }
  const later = said.map((l) => l.text.match(LATER)).filter(Boolean).map((m) => m[1]);
  const both = later.length ? " With a \"Ran on:\" line the run decides, not the \"Run at release:\" line." : "";
  if (later.length && !said.some((l) => /^\s*Ran on:/i.test(l.text))) {
    const why = mustRun(channel, release, from, HEAD_SHA);
    if (why) return fail(say, `${changed} It may not put its run off to the release: ${why}. Run a real hub on it before the merge, and name the run in that part with a line Ran on: <full 40-character hash> (tests/AGENTS.md, "Trying a change in a real hub").`);
    const reason = later.map(reasonOf).find(Boolean);
    if (!reason) return fail(say, `${changed} The "Run at release:" line of its "${section}" part says nothing. Say on that line, without angle brackets, what the release's run has to reach${onlySeen(from, HEAD_SHA).length ? "" : ", or take the line out"}.`);
    say(`${changed} Its "${section}" is put off to the next release: ${reason}`);
    return 0;
  }
  const named = said.map((l) => l.text.match(RAN)).filter(Boolean).map((m) => m[1].toLowerCase());
  const unique = [...new Set(named.filter((s) => /^[0-9a-f]{40}$/.test(s)))];
  const full = unique.slice(0, MAX_NAMED);
  if (!full.length) return fail(say, `${changed} Its "${section}" part names no commit by its full 40-character hash.${both} ${how(section)}`);
  if (!lines.some((l) => l.text.trim() && (l.code || ![RAN, LATER, WITH, TRIED, DRAWN, TESTED, ...(shared ? [STABLE_RAN, EACH] : [])].some((line) => line.test(l.text))))) return fail(say, `${changed} Its "${section}" part names a commit but says nothing of what the hub did. ${how(section)}`);
  // The pull requests a run of several together names beside this one. A release names a run of its own files.
  const others = release ? [] : [...new Set(said.map((l) => l.text.match(WITH)).filter(Boolean).flatMap((m) => m[1].match(/#\d+/g) || []))];
  const notes = [];
  for (const sha of full) {
    if (!fetched(sha)) { notes.push(`${sha}: not found. Push the commit the hub ran before you name it.`); continue; }
    // A release runs as it will merge: the named commit must hold the head's files under the watched folders, not
    // only the same version change on an older base. The version alone may differ: the run of the last pull request
    // before the release ran every other line.
    let why, without, version;
    try {
      ({ why, without, version } = release
        ? { why: sameButVersion(sha, HEAD_SHA, channel) ? "" : "a release names a run of the files its head holds in this channel, and these differ in more than the version.", version: !sameWatched(sha, HEAD_SHA, channel) }
        : replays(BASE_SHA, sha, HEAD_SHA, channel));
    } catch (e) { notes.push(`${sha}: git could not compare it: ${e.message.split("\n")[0]}`); continue; }
    if (!why) {
      const parents = without ? `, once its commits up to ${without} are taken off, which the base branch already holds` : "";
      say(`${changed} The sandbox run named in its body, on ${sha}, holds the same ${version ? "files there but for the version" : `changes there${parents}`}: passed.${shared}`);
      return 0;
    }
    let held = false;
    if (!release) {
      try { held = holds(BASE_SHA, sha, HEAD_SHA, channel); } catch (e) { notes.push(`${sha}: git could not compare it: ${e.message.split("\n")[0]}`); continue; }
    }
    if (held && others.length) {
      say(`${changed} The sandbox run named in its body, on ${sha}, holds every change this pull request makes there, beside changes its "Ran with:" line gives to ${others.slice(0, MAX_NAMED).join(", ")}: passed. ` +
        "The check compared this pull request's changes alone: a reader checks that the rest of that commit is theirs, and that what the run found was put to the pull request it belongs to.");
      return 0;
    }
    notes.push(`${sha}: ${why} A change made after the run needs a new run: run the hub again on the current head and name that commit.${held ? " That commit holds every change of this pull request, and more: where the rest belongs to other pull requests the hub ran together, name them under it on a line Ran with: #<number>, #<number>." : others.length ? " Its \"Ran with:\" line does not help: that commit does not hold every change of this pull request as its head has it." : ""}`);
  }
  if (unique.length > MAX_NAMED) notes.push(`Only the first ${MAX_NAMED} of the ${unique.length} commits named were judged.`);
  return fail(say, `${changed} No commit named under "${section}" holds this pull request's changes there.${both}\n${notes.join("\n")}`);
}

function fail(say, text) {
  say(inActions ? `::error title=sandbox::${text.split("\n")[0]}\n${text}` : text);
  return 1;
}

if (require.main === module) {
  const say = (t) => console.log(t);
  try { process.exitCode = main(process.env, say); }
  catch (e) { process.exitCode = fail(say, `The check could not judge this pull request: ${e.message}`); }
}
module.exports = { main, part, replays, RISKY };
