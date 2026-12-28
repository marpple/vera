#!/usr/bin/env node
"use strict";
// The mechanical steps of a sandbox run (tests/AGENTS.md, "Trying a change in a real hub"): it prepares the copy under
// test, waits on the hub folder, gathers what the folder holds for the pull request's part, and cleans up. It starts no
// session and no hub, answers no ticket, approves nothing, and sends nothing to the hub's sync: the answers are given on
// the dashboard page, by the developer or the agent that drives the run, and what the page sends is the evidence.
//
//   node tools/sandbox-run.cjs prepare --commit <sha> --sandbox <dir> --name <slug> [--canary] [--dir <frozen copy>] [--root <dir>]
//     Checks that the commit exists, is pushed (a remote branch holds it) and holds the plugin, that <slug> has no hub
//     folder yet, and that the sandbox's .claude/settings.local.json can be read. Then it makes the frozen copy,
//     `git worktree add --detach <dir> <sha>` (by default under the temp folder; one that already stands at the commit is
//     used again), turns both installed plugins off in that settings file, keeping every other key, and prints the lines
//     to type. The hub folder is <root>/_hub/<slug>, or <root>/_hub-canary/<slug> with --canary; <root> is the folder
//     Orca keeps the sandbox's worktrees under, by default the parent of <dir>: give --root for a checkout elsewhere.
//     Where <dir> is a linked worktree of the sandbox (an Orca workspace), the cleanup it prints names the sandbox's main
//     clone and the workspace's branch, so that it still works once the workspace is removed.
//   node tools/sandbox-run.cjs name --sandbox <dir> [--like <command>] [--root <dir>]
//     Prints the first name of the list below that the sandbox has no command, no branch and no hub folder for. With
//     --like, a second line names the existing command to model the feature on. It reads the checkout as it stands and
//     fetches nothing: when the checkout is behind its upstream as last fetched, it says so on stderr.
//   node tools/sandbox-run.cjs wait --hub <hub folder> --for <condition> [--timeout <seconds>] [--every <seconds>]
//     Reads the hub folder every 5 s (--every) and exits 0 with an `ok:` line once the condition holds, 1 with a
//     `timeout:` line after 1800 s (--timeout). Conditions:
//       decisions:<n>  state.js holds at least <n> open decisions; decisions:0, none
//       answers:<n>    answers/ holds at least <n> answers of the page, whatever became of them: handled, set aside by
//                      the sync, or still open, and a note that says no counts like an approval
//       handled:<n>    answers/ holds at least <n> answers the hub marked as handled (<id>.done.json). One the sync set
//                      aside before the hub marked it stays <id>.gone.json, also when the hub acted on it: it is not counted
//       item:<id>:<status>  state.js gives that item the status: todo, active, review, walk (its walkthrough waits for the
//                      developer), pr, ready (on the base branch it waits for the merge approval), merged or blocked
//       pr             an item of the hub's own lanes names a pull request
//       closed         state.js says closed: true. The hub is not done then: the final report and its question about
//                      which follow-ups to file come after it (wait for file:report.md, then read the session)
//       file:<path>    that file or folder exists in the hub folder
//     There is no condition for the number of open tickets: state.js alone does not say it. The page and the sync work
//     it out from state.js, the level, live.js (permission prompts, the update notice) and the answers already stored.
//   node tools/sandbox-run.cjs evidence --hub <hub folder> --commit <sha> [--canary] [--out <dir>]
//     Copies what the hub folder holds of state.js, state.good*.js, live.js, spec.md, specs/, answers/, decisions/,
//     talks/, reviews/, walkthroughs/, walk-feedback/, report.md and sync.log to <dir> (by default a new folder under the
//     temp folder), compares each template in the hub folder but state.js with the commit's, byte for byte, and prints the
//     frame of the pull request's part: the heading, `Ran on: <full hash>`, the comparison, the answers stored, the pull
//     requests, and whether state.js says closed. The answers come in the order they were sent, each with its time, what
//     it holds (an option, a walkthrough's round and head, a merge's pull request and head) and what became of it, by the
//     name the sync gave its file: <id>.json still open, <id>.done.json handled, <id>.gone.json set aside.
//     Facts of the folder only: what the hub did, and what the run did not reach, is written by whoever watched it.
//   node tools/sandbox-run.cjs clean --sandbox <dir> --hub <hub folder> --frozen <dir> [--branch <name>] [--yes] [--even-live] [--force-branch]
//     Prints what it would remove, and removes it only with --yes: the hub folder, the frozen copy
//     (`git worktree remove --force`) and, when named, a local branch of the sandbox that its HEAD or origin/main holds
//     (--force-branch: any). It refuses, and then removes nothing: a hub folder that is not a folder with state.js right
//     under _hub or _hub-canary, a frozen copy that is not a detached worktree of this repo, a hub folder whose
//     sync.pid names a live process (--even-live: remove it anyway), and a branch that a worktree of the sandbox still
//     holds. It lists the sandbox's other worktrees and branches and touches none.
// Every subcommand takes --repo <vera clone>: where git looks the commit up, by default the clone this file is in.
// Exit 0: done. Exit 1: the wait timed out, or a removal failed. Exit 2: the usage, or `refused: <reason>`.
// state.js is read as data, the way skills/hub/scripts/statefile.cjs gives it, never required.
// Left out on purpose: commands for Orca (a workspace, a terminal, a tab) and a snapshot of a pull request's body. The
// tool depends neither on Orca nor on the network, so it also runs where neither is there.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { run } = require("../skills/hub/scripts/statefile.cjs");

// The sandbox's commands are throwaway features: a run asks the hub for one more, and nothing uses them afterwards.
// So a name only has to be free there. Plural nouns, as the notes CLI names its commands.
const CANDIDATES = ["bookmarks", "reminders", "labels", "drafts", "folders", "shortcuts", "templates", "checklists", "snippets",
  "highlights", "favorites", "journals", "digests", "streaks", "badges", "quotes", "outlines", "footnotes", "aliases", "macros",
  "mentions", "stickers", "ratings", "backlinks", "attachments", "citations", "glossaries", "timelines", "summaries", "previews"];
// What `evidence` copies when the hub folder holds it.
const KEPT = ["state.js", "live.js", "spec.md", "specs", "answers", "decisions", "talks", "reviews", "walkthroughs", "walk-feedback", "report.md", "sync.log"];
// And the copies of state.js the hub keeps as the last good ones: state.good.js, state.good.<n>.js.
const KEPT_TOO = /^state\.good(\.[A-Za-z0-9_-]+)?\.js$/;
// The statuses of an item, as skills/hub/templates/state.js names them.
const STATUSES = ["todo", "active", "review", "walk", "pr", "ready", "merged", "blocked"];
const USAGE = `usage: node tools/sandbox-run.cjs <subcommand> [options]
  prepare  --commit <sha> --sandbox <dir> --name <slug> [--canary] [--dir <frozen copy>] [--root <dir>]
  name     --sandbox <dir> [--like <command>] [--root <dir>]
  wait     --hub <hub folder> --for <condition> [--timeout <seconds>] [--every <seconds>]
             decisions:<n>       at least <n> open decisions in state.js; decisions:0, none
             answers:<n>         at least <n> answers under answers/: handled, set aside or still open, a note that says no included
             handled:<n>         at least <n> answers the hub marked as handled (<id>.done.json)
             item:<id>:<status>  the item's status in state.js: ${STATUSES.join(", ")}
             pr                  an item of the hub's own lanes names a pull request
             closed              state.js says closed: true; the hub's last question (which follow-ups to file) comes after it
             file:<path>         that file or folder exists in the hub folder
  evidence --hub <hub folder> --commit <sha> [--canary] [--out <dir>]
  clean    --sandbox <dir> --hub <hub folder> --frozen <dir> [--branch <name>] [--yes] [--even-live] [--force-branch]
  each takes --repo <vera clone> (default: the clone this file is in)`;

class Refusal extends Error {}
const refuse = (why) => { throw new Refusal(why); };
const SLUG = /^[a-z0-9][a-z0-9-]{0,62}$/;
const isDir = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };
const exists = (p) => { try { fs.lstatSync(p); return true; } catch { return false; } };
const real = (p) => { try { return fs.realpathSync(p); } catch { return path.resolve(p); } };
const oneLine = (v, max = 120) => String(v).replace(/\s+/g, " ").trim().slice(0, max);
const quote = (p) => `'${String(p).replaceAll("'", `'\\''`)}'`;

function git(cwd, ...args) {
  return execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}
const gitOk = (cwd, ...args) => { try { git(cwd, ...args); return true; } catch { return false; } };

// The options of a subcommand: `values` take the next argument, `flags` take none. Anything else is the usage.
function parse(argv, values, flags) {
  const o = {};
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i].startsWith("--") ? argv[i].slice(2) : "";
    if (flags.includes(key)) o[key] = true;
    else if (values.includes(key) && i + 1 < argv.length && !(key in o)) o[key] = argv[++i];
    else return null;
  }
  return o;
}

// The full hash of a commit of the clone, and whether a remote branch holds it.
function commitOf(repo, name) {
  if (!isDir(repo) || !gitOk(repo, "rev-parse", "--git-dir")) refuse(`${repo} is no git clone`);
  if (!/^[0-9a-f]{7,40}$/i.test(name)) refuse(`${oneLine(name, 60)} is no commit hash: name the commit by 7 to 40 hex characters`);
  let sha;
  try { sha = git(repo, "rev-parse", "--verify", "--quiet", `${name}^{commit}`); }
  catch { refuse(`the clone holds no commit ${name}`); }
  return sha;
}
const pushed = (repo, sha) => { try { return git(repo, "branch", "-r", "--contains", sha).split("\n").some((l) => l.trim()); } catch { return false; } };

const channel = (canary) => (canary
  ? { hubs: "_hub-canary", plugin: "canary", command: "/vera-canary:hub", templates: "canary/skills/hub/templates", heading: "### Canary sandbox run" }
  : { hubs: "_hub", plugin: "", command: "/vera:hub", templates: "skills/hub/templates", heading: "### Sandbox run" });

function sandboxOf(o, hint = "") {
  if (!isDir(o.sandbox)) refuse(`${o.sandbox} is no folder: name a checkout or worktree of the sandbox repo${hint}`);
  const sandbox = path.resolve(o.sandbox);
  return { sandbox, root: path.resolve(o.root || path.dirname(sandbox)) };
}

// The main clone of the sandbox when <dir> is a linked worktree of it, as an Orca workspace is, else null: what
// `git rev-parse --git-common-dir` names is the main clone's .git.
function mainCloneOf(sandbox) {
  try {
    const common = path.resolve(sandbox, git(sandbox, "rev-parse", "--git-common-dir"));
    if (path.basename(common) !== ".git" || !isDir(common)) return null;
    return real(path.dirname(common)) === real(git(sandbox, "rev-parse", "--show-toplevel")) ? null : path.dirname(common);
  } catch { return null; }
}

// The worktrees of a clone, as `git worktree list --porcelain` gives them: [{ path, head, detached, branch }], the main one first.
function worktrees(repo) {
  return git(repo, "worktree", "list", "--porcelain").split("\n\n").filter(Boolean).map((block) => {
    const lines = block.split("\n");
    const field = (name) => (lines.find((l) => l.startsWith(`${name} `)) || "").slice(name.length + 1);
    return { path: field("worktree"), head: field("HEAD"), detached: lines.includes("detached"), branch: field("branch").replace(/^refs\/heads\//, "") };
  });
}

function prepare(o, repo) {
  if (!o.commit || !o.sandbox || !o.name) return null;
  if (!SLUG.test(o.name)) refuse(`${oneLine(o.name, 60)} is no slug: lower-case letters, digits and "-"`);
  const c = channel(o.canary);
  const sha = commitOf(repo, o.commit);
  if (!pushed(repo, sha)) refuse(`no remote branch holds ${sha}: push it first, since the sandbox check fetches the commit a part names`);
  const manifest = path.posix.join(c.plugin, ".claude-plugin/plugin.json");
  if (!gitOk(repo, "cat-file", "-e", `${sha}:${manifest}`)) refuse(`${sha} holds no ${manifest}`);
  const { sandbox, root } = sandboxOf(o);
  const hub = path.join(root, c.hubs, o.name);
  if (exists(hub)) refuse(`${hub} exists already: take another name, or clean the earlier run up first`);
  const settingsFile = path.join(sandbox, ".claude", "settings.local.json");
  let settings = {};
  if (exists(settingsFile)) {
    try { settings = JSON.parse(fs.readFileSync(settingsFile, "utf8")); } catch { settings = null; }
    if (!settings || typeof settings !== "object" || Array.isArray(settings)) refuse(`${settingsFile} is no JSON object: fix it by hand, nothing was changed`);
  }
  const frozen = path.resolve(o.dir || path.join(os.tmpdir(), `vera-sandbox-run-${sha.slice(0, 12)}`));
  const standing = worktrees(repo).find((w) => real(w.path) === real(frozen));
  if (standing && (standing.head !== sha || !standing.detached)) refuse(`${frozen} is a worktree that does not stand detached at ${sha}`);
  if (!standing && exists(frozen)) refuse(`${frozen} exists already and is no worktree of ${repo}`);
  if (!standing) git(repo, "worktree", "add", "--detach", frozen, sha);
  const plugins = settings.enabledPlugins && typeof settings.enabledPlugins === "object" && !Array.isArray(settings.enabledPlugins) ? settings.enabledPlugins : {};
  settings.enabledPlugins = { ...plugins, "vera@mco": false, "vera-canary@mco": false };
  fs.mkdirSync(path.dirname(settingsFile), { recursive: true });
  fs.writeFileSync(settingsFile, `${JSON.stringify(settings, null, 2)}\n`);
  // An Orca workspace is a linked worktree on a branch of its own, and it is removed before or after the cleanup: so the
  // cleanup names the main clone, which stays, and the branch, which only goes once no worktree holds it.
  const main = mainCloneOf(sandbox);
  let branch = "";
  if (main) try { branch = git(sandbox, "symbolic-ref", "-q", "--short", "HEAD"); } catch {}
  if (["main", "master"].includes(branch)) branch = "";
  const cleanup = `  node tools/sandbox-run.cjs clean --sandbox ${quote(main || sandbox)} --hub ${quote(hub)} --frozen ${quote(frozen)}`;
  console.log([
    `commit: ${sha}`,
    `frozen copy: ${frozen}${standing ? " (it stood there already)" : ""}`,
    `settings: ${settingsFile} turns vera@mco and vera-canary@mco off`,
    `hub folder: ${hub}`,
    "",
    "In a terminal of the sandbox, type:",
    `  cd ${quote(sandbox)}`,
    `  claude --plugin-dir ${quote(path.join(frozen, c.plugin))}`,
    `  ${c.command} ${o.name}`,
    "",
    "Edit nothing in the frozen copy while the hub runs. A hub that hands over opens a session that --plugin-dir does not reach:",
    'tests/AGENTS.md, "Trying a change in a real hub", says how to link the skill for that case.',
    "",
    "Afterwards:",
    `  node tools/sandbox-run.cjs evidence --hub ${quote(hub)} --commit ${sha}${o.canary ? " --canary" : ""}`,
    cleanup,
    ...(main ? [
      ...(branch ? [`${cleanup} --branch ${quote(branch)}`] : []),
      `${sandbox} is a linked worktree of ${main}, so the cleanup names that clone: it works before and after the workspace is removed.`,
      ...(branch ? [`The second line also deletes the workspace's branch ${branch}: it is refused, and removes nothing, while a worktree still holds that branch.`] : []),
    ] : []),
  ].join("\n"));
  return 0;
}

function name(o) {
  if (!o.sandbox) return null;
  const { sandbox, root } = sandboxOf(o);
  const commands = path.join(sandbox, "src", "commands");
  let taken;
  try { taken = fs.readdirSync(commands).filter((f) => f.endsWith(".js")).map((f) => f.slice(0, -3).toLowerCase()); }
  catch { refuse(`${commands} cannot be read: is ${sandbox} a checkout of the sandbox repo?`); }
  if (o.like !== undefined && !taken.includes(o.like.toLowerCase())) refuse(`the sandbox has no command ${oneLine(o.like, 60)} in src/commands/`);
  let branches = "";
  try { branches = git(sandbox, "branch", "-a", "--format=%(refname:short)").toLowerCase(); } catch {}
  // A name is taken by a command, by a branch that holds it as a word, and by a hub folder of either channel.
  const free = CANDIDATES.find((n) => !taken.includes(n) && !new RegExp(`(^|[^a-z0-9])${n}([^a-z0-9]|$)`, "m").test(branches)
    && !exists(path.join(root, "_hub", n)) && !exists(path.join(root, "_hub-canary", n)));
  if (!free) refuse(`every name of the list is taken in ${sandbox}: add names to CANDIDATES in tools/sandbox-run.cjs`);
  // No fetch here: the tool does not touch the network. What the last fetch brought is enough to say that the checkout is old.
  let behind = 0;
  try { behind = Number(git(sandbox, "rev-list", "--count", "HEAD..@{u}")); } catch {} // no upstream, or a detached HEAD: nothing to compare
  if (behind > 0) console.error(`sandbox-run: ${sandbox} is ${behind} commit(s) behind its upstream as last fetched, and this tool fetches nothing: a command or a branch added since is not seen. Update the checkout and ask again.`);
  console.log(free);
  if (o.like !== undefined) console.log(`model it on: src/commands/${o.like}.js`);
  return 0;
}

// window.HUB_STATE of a hub folder as data, or null while the file is missing, half written, or sets none.
function stateOf(hub) {
  try {
    const file = path.join(hub, "state.js");
    if (!fs.statSync(file).isFile()) return null;
    const state = run(fs.readFileSync(file, "utf8")).HUB_STATE;
    return state && typeof state === "object" && !Array.isArray(state) ? state : null;
  } catch { return null; }
}
const rows = (v) => (Array.isArray(v) ? v.filter((x) => x && typeof x === "object") : []);
// The items of the hub's own lanes that name a pull request.
const prsOf = (state) => rows(state && state.lanes).filter((l) => l.countsAsPr).flatMap((l) => rows(l.items)).filter((i) => Number.isInteger(i.pr) && i.pr > 0);
// The answers of the page a hub folder holds: [{ file, answer }] in the order they were sent (`at`, then the file's
// name), an unreadable one with answer null and last.
function answersOf(hub) {
  let names = [];
  try { names = fs.readdirSync(path.join(hub, "answers")).filter((f) => f.endsWith(".json")).sort(); } catch {}
  const at = (x) => (x.answer && Number.isFinite(x.answer.at) ? x.answer.at : Infinity);
  return names.map((file) => {
    let answer = null;
    try { answer = JSON.parse(fs.readFileSync(path.join(hub, "answers", file), "utf8")); } catch {}
    return { file, answer: answer && typeof answer === "object" && !Array.isArray(answer) ? answer : null };
  }).sort((a, b) => (at(a) === at(b) ? 0 : at(a) < at(b) ? -1 : 1)); // a stable sort: the names stay in order within one time
}
// What became of an answer, by the name its file has and the marks beside it, as skills/hub/templates/sync.cjs writes
// them: <id>.json is open, <id>.done.json is one the hub marked as handled, <id>.gone.json is one the sync set aside
// (its to-do closed, a later answer replaced it, or it was taken back) before the hub marked it; the empty file <id>.read
// marks one the hub was given to read. A set-aside answer may still be one the hub acted on: the hub writes state.js
// first, and the to-do that closes with it retires the answer before the mark.
function fateOf(hub, file, a) {
  const read = exists(path.join(hub, "answers", `${a.id}.read`)) ? "the hub read it" : "the hub had not read it";
  if (file === `${a.id}.done.json`) return { fate: "done", text: "handled" };
  if (file === `${a.id}.gone.json`) return { fate: "gone", text: `set aside by the sync, ${read}` };
  if (file === `${a.id}.json`) return { fate: "open", text: `still open, ${read}` };
  return { fate: "", text: `kept as \`${file}\`` };
}
// What an answer holds, without the developer's own words: those stay in the copy.
function heldBy(a) {
  const code = (v) => (typeof v === "string" && v ? `\`${oneLine(v, 80)}\`` : "none");
  const words = typeof a.text === "string" && a.text ? " with own words" : "";
  if (a.kind === "walk") return `approval of round ${code(a.round)} at head ${code(a.head)}${words}`;
  if (a.kind === "merge") return `approval of pull request ${Number.isInteger(a.pr) ? `#${a.pr}` : "without a number"} at head ${code(a.head)}${words}`;
  if (a.kind === "level") return `level asked for${typeof a.from === "string" ? `, from ${code(a.from)}` : ""}`;
  if (typeof a.option === "string") return `option "${oneLine(a.option)}"${words}`;
  return a.explain === true ? "asked to explain" : words ? "own words" : "no option";
}

// What a condition reads in the hub folder: { ok, seen }, where `seen` says what is there now.
function conditionOf(text) {
  const count = /^(decisions|answers):(\d{1,4})$/.exec(text);
  if (count && count[1] === "decisions") {
    const n = Number(count[2]);
    return (hub) => {
      const state = stateOf(hub);
      if (!state) return { ok: false, seen: "no state.js that runs" };
      const open = rows(state.decisions).filter((d) => d.status === "open").length;
      return { ok: n === 0 ? open === 0 : open >= n, seen: `${open} open decision(s)` };
    };
  }
  if (count) return (hub) => { const n = answersOf(hub).length; return { ok: n >= Number(count[2]), seen: `${n} answer(s) under answers/` }; };
  const handled = /^handled:(\d{1,4})$/.exec(text);
  if (handled) return (hub) => {
    const n = answersOf(hub).filter(({ file, answer: a }) => a && file === `${a.id}.done.json`).length;
    return { ok: n >= Number(handled[1]), seen: `${n} answer(s) marked as handled under answers/` };
  };
  const item = /^item:([A-Za-z0-9_-]{1,64}):([a-z]{1,20})$/.exec(text);
  if (item) {
    if (!STATUSES.includes(item[2])) refuse(`${item[2]} is no status of an item: ${STATUSES.join(", ")}`);
    return (hub) => {
      const state = stateOf(hub);
      if (!state) return { ok: false, seen: "no state.js that runs" };
      const found = rows(state.lanes).flatMap((l) => rows(l.items)).find((i) => i.id === item[1]);
      return { ok: !!found && found.status === item[2], seen: found ? `${item[1]} is ${oneLine(found.status, 20)}` : `no item ${item[1]} in state.js` };
    };
  }
  if (text === "pr") return (hub) => {
    const state = stateOf(hub), prs = prsOf(state);
    return { ok: prs.length > 0, seen: !state ? "no state.js that runs" : prs.length ? `pull request ${prs.map((i) => `#${i.pr}`).join(", ")}` : "no pull request" };
  };
  if (text === "closed") return (hub) => {
    const state = stateOf(hub);
    // cleanup.md, "Closing the hub": closed: true is step 3, the final report step 4, the question about the follow-ups step 5.
    return { ok: !!state && state.closed === true, seen: !state ? "no state.js that runs" : `closed: ${state.closed === true}`,
      then: "the hub is not done yet: the final report and its question about which follow-ups to file come after this" };
  };
  const file = /^file:(.+)$/.exec(text);
  if (file) {
    const rel = path.normalize(file[1]);
    if (path.isAbsolute(rel) || rel === ".." || rel.startsWith(`..${path.sep}`)) refuse(`${file[1]} is no path inside the hub folder`);
    return (hub) => { const ok = exists(path.join(hub, rel)); return { ok, seen: `${rel} ${ok ? "exists" : "is not there"}` }; };
  }
  return null;
}

async function wait(o) {
  if (!o.hub || !o.for) return null;
  const seconds = (v, fallback) => (v === undefined ? fallback : /^\d+(\.\d+)?$/.test(v) ? Number(v) : NaN);
  const timeout = seconds(o.timeout, 1800), every = seconds(o.every, 5);
  const check = conditionOf(o.for);
  if (!check || Number.isNaN(timeout) || Number.isNaN(every) || every <= 0) return null;
  const hub = path.resolve(o.hub), end = Date.now() + timeout * 1000;
  for (;;) {
    const { ok, seen, then } = check(hub);
    if (ok) { console.log(`ok: ${o.for}: ${seen}${then ? ` (${then})` : ""}`); return 0; }
    if (Date.now() >= end) { console.log(`timeout: ${o.for} did not hold within ${timeout} s: ${seen}`); return 1; }
    await new Promise((done) => setTimeout(done, Math.min(every * 1000, Math.max(end - Date.now(), 1))));
  }
}

function evidence(o, repo) {
  if (!o.hub || !o.commit) return null;
  const hub = path.resolve(o.hub), c = channel(o.canary);
  if (!isDir(hub) || !exists(path.join(hub, "state.js"))) refuse(`${hub} is no hub folder: it holds no state.js`);
  const sha = commitOf(repo, o.commit);
  let templates;
  try { templates = git(repo, "ls-tree", "--name-only", `${sha}:${c.templates}`).split("\n").filter((f) => f && f !== "state.js"); }
  catch { refuse(`${sha} holds no ${c.templates}`); }
  const out = path.resolve(o.out || path.join(os.tmpdir(), `vera-sandbox-evidence-${path.basename(hub)}-${sha.slice(0, 12)}`));
  if (exists(out) && (!isDir(out) || fs.readdirSync(out).length)) refuse(`${out} exists already and is not empty: name another --out`);
  fs.mkdirSync(out, { recursive: true });
  const copied = [...KEPT.filter((entry) => exists(path.join(hub, entry))), ...fs.readdirSync(hub).filter((f) => KEPT_TOO.test(f)).sort()];
  for (const entry of copied) fs.cpSync(path.join(hub, entry), path.join(out, entry), { recursive: true });

  const compared = templates.map((file) => {
    let mine;
    try { mine = fs.readFileSync(path.join(hub, file)); } catch { return `- \`${file}\`: not in the hub folder`; }
    const theirs = execFileSync("git", ["show", `${sha}:${c.templates}/${file}`], { cwd: repo, stdio: ["ignore", "pipe", "pipe"], maxBuffer: 1 << 28 });
    return `- \`${file}\`: ${mine.equals(theirs) ? "same" : "differs"}`;
  });
  // Of an answer only what names it, in the order they were sent: a note that says no then stands between the approvals.
  let aside = false;
  const answers = answersOf(hub).map(({ file, answer: a }) => {
    if (!a) return `- \`answers/${file}\`: not readable as JSON`;
    const when = Number.isFinite(a.at) && Math.abs(a.at) < 8.64e15 ? new Date(a.at).toISOString().replace(/\.\d+Z$/, "Z") : "no time";
    const talk = typeof a.talk === "string" ? `talk named (\`${oneLine(a.talk)}\`)` : "no talk named";
    const { fate, text } = fateOf(hub, file, a);
    aside = aside || fate === "gone";
    return `- ${when} ${oneLine(a.kind, 20)} \`${oneLine(a.ref, 80)}\`: ${heldBy(a)}, ${talk}, ${text}`;
  });
  if (aside) answers.push("Set aside: the sync retired the answer (`<id>.gone.json`) because its to-do closed, a later answer replaced it, or it was taken back, before the hub marked it as handled. The file does not say whether the hub acted on it.");
  const state = stateOf(hub), prs = prsOf(state);
  console.log([
    c.heading, "",
    `Ran on: ${sha}`, "",
    `The hub folder's copies against \`${c.templates}/\` of that commit, byte for byte:`,
    ...compared, "",
    answers.length ? "Answers the page stored, in the order they were sent:" : "Answers the page stored: none", ...answers, "",
    !state ? "Pull requests: `state.js` does not run" : prs.length ? `Pull requests: ${prs.map((i) => `#${i.pr} (${oneLine(i.id, 40)}, ${oneLine(i.status, 20)})`).join(", ")}` : "Pull requests: none in `state.js`",
    !state ? "Closed: unknown" : `Closed: \`state.js\` says \`closed: ${state.closed === true}\``,
  ].join("\n"));
  console.error(`sandbox-run: copied ${copied.join(", ") || "nothing"} to ${out}`);
  if (!pushed(repo, sha)) console.error(`sandbox-run: no remote branch holds ${sha}: push it before the part names it`);
  if (compared.some((l) => !l.endsWith(": same"))) console.error("sandbox-run: a copy differs from the commit's: the hub may have run another copy than the one named");
  return 0;
}

function liveSync(hub) {
  let pid;
  try { pid = Number(fs.readFileSync(path.join(hub, "sync.pid"), "utf8").trim()); } catch { return 0; }
  if (!Number.isInteger(pid) || pid <= 0) return 0;
  try { process.kill(pid, 0); return pid; } catch (e) { return e.code === "EPERM" ? pid : 0; }
}

function clean(o, repo) {
  if (!o.sandbox || !o.hub || !o.frozen) return null;
  const { sandbox } = sandboxOf(o, "; for a workspace that is removed, name the sandbox's main clone");
  const hub = path.resolve(o.hub), frozen = path.resolve(o.frozen);
  const plan = [], notes = [];

  // The hub folder: a real folder with state.js, right under _hub or _hub-canary. One that is gone already is skipped.
  if (exists(hub)) {
    if (fs.lstatSync(hub).isSymbolicLink() || !isDir(hub)) refuse(`${hub} is no folder`);
    if (!["_hub", "_hub-canary"].includes(path.basename(path.dirname(hub)))) refuse(`${hub} is not right under _hub or _hub-canary`);
    if (!exists(path.join(hub, "state.js"))) refuse(`${hub} is no hub folder: it holds no state.js`);
    const pid = liveSync(hub);
    if (pid && !o["even-live"]) refuse(`sync.pid of ${hub} names the live process ${pid}: close the hub first, or pass --yes --even-live`);
    if (pid) notes.push(`sync.pid names the live process ${pid}; this tool does not stop it`);
    const state = stateOf(hub);
    if (!state || state.closed !== true) notes.push("state.js of the hub folder does not say closed: true");
    plan.push({ what: `the hub folder ${hub}`, remove: () => fs.rmSync(hub, { recursive: true, force: true }) });
  } else notes.push(`${hub} is gone already`);

  // The frozen copy: a detached worktree of the clone, never its main worktree and never the one this tool runs from.
  const all = worktrees(repo), copy = all.find((w) => real(w.path) === real(frozen));
  if (copy) {
    if (copy === all[0] || !copy.detached) refuse(`${frozen} is no frozen copy: it is ${copy === all[0] ? "the clone's main worktree" : "a worktree on a branch"}`);
    if (real(frozen) === real(path.join(__dirname, ".."))) refuse(`${frozen} is the worktree this tool runs from`);
    plan.push({ what: `the frozen copy ${frozen} (git worktree remove --force)`, remove: () => git(repo, "worktree", "remove", "--force", copy.path) });
  } else if (exists(frozen)) refuse(`${frozen} is no worktree of ${repo}`);
  else notes.push(`${frozen} is gone already`);

  let trees = [], branches = [];
  try { trees = worktrees(sandbox); } catch { refuse(`${sandbox} is no git clone`); }
  const others = trees.slice(1).map((w) => w.path).filter((p) => real(p) !== real(sandbox));
  try { branches = git(sandbox, "branch", "--format=%(refname:short)").split("\n").filter(Boolean); } catch {}
  if (o.branch !== undefined) {
    if (!branches.includes(o.branch)) notes.push(`the sandbox has no local branch ${oneLine(o.branch, 80)}`);
    else {
      const current = gitOk(sandbox, "symbolic-ref", "-q", "HEAD") ? git(sandbox, "symbolic-ref", "--short", "HEAD") : "";
      const main = o.branch === current ? mainCloneOf(sandbox) : null;
      if (["main", "master", current].includes(o.branch)) refuse(`${o.branch} is the sandbox's ${o.branch === current ? "current" : "base"} branch${main ? `: remove this workspace first, then name the sandbox's main clone, --sandbox ${quote(main)}` : ""}`);
      // A branch that another worktree of the sandbox holds, as an Orca workspace does, goes only once that worktree is removed.
      const holder = trees.find((w) => w.branch === o.branch);
      if (holder) refuse(`${o.branch} is checked out in the sandbox's worktree ${holder.path}: remove that worktree first`);
      const held = ["HEAD", "origin/main"].some((ref) => gitOk(sandbox, "merge-base", "--is-ancestor", o.branch, ref));
      if (!held && !o["force-branch"]) refuse(`neither HEAD nor origin/main of the sandbox holds ${o.branch}: a squash merge leaves it so; pass --force-branch to delete it anyway`);
      plan.push({ what: `the sandbox's local branch ${o.branch}${held ? "" : " (not merged)"}`, remove: () => git(sandbox, "branch", "-D", o.branch) });
      branches = branches.filter((b) => b !== o.branch);
    }
  }

  let failed = 0;
  for (const step of plan) {
    if (!o.yes) { console.log(`would remove: ${step.what}`); continue; }
    try { step.remove(); console.log(`removed: ${step.what}`); }
    catch (e) { failed++; console.log(`failed: ${step.what}: ${oneLine(e.stderr || e.message, 200)}`); }
  }
  if (!plan.length) console.log("nothing to remove");
  for (const note of notes) console.log(`note: ${note}`);
  // What "Leave it clean" asks to check by hand: other sessions' runs stand here too, so they are listed, never removed.
  for (const p of others) console.log(`left in the sandbox: worktree ${p}`);
  for (const b of branches.filter((b) => !["main", "master"].includes(b))) console.log(`left in the sandbox: branch ${b}`);
  if (!o.yes && plan.length) console.log("Nothing was removed: pass --yes to remove it.");
  return failed ? 1 : 0;
}

const COMMANDS = {
  prepare: [prepare, ["commit", "sandbox", "name", "dir", "root"], ["canary"]],
  name: [name, ["sandbox", "like", "root"], []],
  wait: [wait, ["hub", "for", "timeout", "every"], []],
  evidence: [evidence, ["hub", "commit", "out"], ["canary"]],
  clean: [clean, ["sandbox", "hub", "frozen", "branch"], ["yes", "even-live", "force-branch"]],
};

async function main(argv) {
  const usage = () => { console.error(USAGE); return 2; };
  const [command, values, flags] = COMMANDS[argv[0]] || [];
  if (!command) return usage();
  const o = parse(argv.slice(1), [...values, "repo"], flags);
  if (!o) return usage();
  try {
    const code = await command(o, path.resolve(o.repo || path.join(__dirname, "..")));
    return code === null ? usage() : code;
  } catch (e) {
    if (!(e instanceof Refusal)) throw e;
    console.error(`refused: ${e.message}`);
    return 2;
  }
}

if (require.main === module) main(process.argv.slice(2)).then((code) => { process.exitCode = code; });
module.exports = { CANDIDATES, KEPT, STATUSES, conditionOf, parse };
