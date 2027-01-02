#!/usr/bin/env node
"use strict";
// The mechanical steps of a sandbox run (tests/AGENTS.md, "Trying a change in a real hub"): it prepares the copy under
// test, waits on the hub folder, gathers what the folder holds for the pull request's part, and cleans up. It starts no
// session and no hub, answers no ticket, approves nothing, and sends nothing to the hub's sync: the answers are given on
// the dashboard page, by the developer or the agent that drives the run, and what the page sends is the evidence.
//
//   node tools/sandbox-run.cjs prepare --commit <sha> --sandbox <dir> --name <slug> [--canary] [--dir <frozen copy>] [--root <dir>]
//     Checks that the commit exists, is pushed (a remote branch holds it) and holds the plugin, that <slug> has no hub
//     folder of either channel and no seed's record yet, as `seed` does, and that the sandbox's
//     .claude/settings.local.json can be read. Then it makes the frozen copy,
//     `git worktree add --detach <dir> <sha>`, turns both installed plugins off in that settings file, keeping every other
//     key, and prints the lines to type. Each run has a copy of its own, since the cleanup of the run removes it: by
//     default a folder under the temp folder, named after the commit, the channel, the slug and the hub folder, which the
//     same run prepared again uses again. --dir names one that is not there yet: a copy that stands is refused.
//     The hub folder is <root>/_hub/<slug>, or <root>/_hub-canary/<slug> with --canary; <root> is the folder
//     Orca keeps the sandbox's worktrees under, by default the parent of <dir>: give --root for a checkout elsewhere.
//     Where <dir> is a linked worktree of the sandbox (an Orca workspace), the cleanup it prints names the sandbox's main
//     clone and the workspace's branch, so that it still works once the workspace is removed.
//     A name that only `seed` refuses, for its form, for a command or a branch the sandbox had at the last fetch, or for a
//     place before the first command, it takes, and says so above the lines: a run from the first message can use it.
//     The lines it prints name this file by its full path, and the clone by its main worktree (--repo), so they run from
//     any folder, and with the tool of any other checkout, one of a separate clone included. Only where this file is the
//     frozen copy's own does the cleanup not: it has to run at the root of another checkout, and the output says so.
//   node tools/sandbox-run.cjs name --sandbox <dir> [--like <command>] [--root <dir>]
//     Prints the first name of the list below that the sandbox has no command, no branch, no hub folder and no seed's
//     record for. With --like, a second line names the existing command to model the feature on. It reads the checkout
//     as it stands and fetches nothing: when the checkout is behind its upstream as last fetched, it says so on stderr.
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
//       closed         state.js says closed: true. The hub is not done then: report.md is saved before it, and the final
//                      report in the chat and its question about which follow-ups to file come after it (read the session)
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
//   node tools/sandbox-run.cjs seed <point> --sandbox <dir> --name <command> --from <terminal handle> [--root <dir>]
//     Builds, in the sandbox, the state a hub left at a point of a run, for a new hub session to resume (`/vera:hub <name>`),
//     so that a run of a change that takes effect after the point starts there (tests/AGENTS.md says when that is enough).
//     The points, each a fixture under tools/sandbox-seeds/: the hub folder of a real run, re-targeted (the command's name,
//     the branch, the pull request, the heads and hashes, the Run, the paths and the times):
//       decided        a hub folder with its standing choices and one product decision answered, and no plan yet
//       merge-waiting  a small change (a counting command <command>) on a branch feat/notes-<command> in a workspace of its
//                      own, pushed, its pull request open with green CI, the item reviewed (plan approved, round 1 of the
//                      walkthrough approved, PASS recorded) and its merge waiting for the approval
//       review-waiting such a change one step after its worker finished: committed and not pushed, its walkthrough
//                      written, and the worker's ask for the review unread in the Run's inbox
//       walk-waiting   the same item once round 1 of the review passed: its walkthrough waits for the developer's approval,
//                      and the worker for the answer to its ask. No pull request is open at either
//     What a script of the hub makes, that script makes here, from --repo: the templates are that copy's, walkcheck.cjs
//     checks the walkthrough against the commit and writes its diff, diffhash.cjs gives the hash of the reviewed lines,
//     the sandbox's own `node --test` passes on the commit before the push and gives the count the worker reports,
//     checkswait.cjs waits for green CI, allow.cjs writes the worker's rules, statecheck.cjs passes state.js and saves
//     state.good.js. What Orca makes, Orca makes: the Run (`run-create`, as the terminal --from names, which must not
//     be a session that coordinates another Run: the Run binds to it until the hub's `run-use` takes it), the worker's
//     workspace, and the worker, a real session that is told the work is done and reports it, so that the hub's `send`
//     reaches a worker that holds the spec. It needs `orca` and `gh`, and the network: the other subcommands need neither.
//     It refuses a name before it makes anything, also one that would stand first in the sandbox's list of commands, where
//     a point with a change finds no line above it. Then it writes <root>/_hub-seeds/<command>.json, with all it is about
//     to make, and prints the cleanup with that <root>, by the full path of this file, and what to do once that is gone.
//   node tools/sandbox-run.cjs clean --sandbox <dir> --seed <command> [--root <dir>] [--yes] [--even-live]
//     Removes what that record names, and only that: it closes the pull request when it is open and its branch is the
//     seed's, deletes the branch on GitHub and here, removes the worker's workspace, the hub folder and the record.
//     Without a record of that name it refuses, whatever stands under the name.
// Every subcommand takes --repo <vera clone>: where git looks the commit up, by default the clone this file is in.
// Exit 0: done. Exit 1: the wait timed out, or a removal failed. Exit 2: the usage, or `refused: <reason>`.
// state.js is read as data, the way skills/hub/scripts/statefile.cjs gives it, never required.
// Left out on purpose: commands for Orca (a workspace, a terminal, a tab) and a snapshot of a pull request's body. But
// for `seed` and the cleanup of one, the tool depends neither on Orca nor on the network, so it also runs where neither is.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createHash } = require("node:crypto");
const { execFileSync } = require("node:child_process");
const { run } = require("../skills/hub/scripts/statefile.cjs");

// The sandbox's commands are throwaway features: a run asks the hub for one more, and nothing uses them afterwards.
// So a name only has to be free there. Plural nouns, as the notes CLI names its commands, of at most the 10 letters `seed` takes.
const CANDIDATES = ["bookmarks", "reminders", "labels", "drafts", "folders", "shortcuts", "templates", "checklists", "snippets",
  "highlights", "favorites", "journals", "digests", "streaks", "badges", "quotes", "outlines", "footnotes", "aliases", "macros",
  "mentions", "stickers", "ratings", "backlinks", "citations", "glossaries", "timelines", "summaries", "previews"];
// What `evidence` copies when the hub folder holds it.
const KEPT = ["state.js", "live.js", "spec.md", "specs", "answers", "decisions", "talks", "reviews", "walkthroughs", "walk-feedback", "report.md", "sync.log", "start-page.json"];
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
  seed     <point> --sandbox <dir> --name <command> --from <terminal handle> [--root <dir>]
             decided             a hub folder with one answered decision and no plan yet
             merge-waiting       a pull request open and reviewed, with green CI, its merge waiting for the approval
             review-waiting      a commit that is not pushed, its worker's ask for the review not read yet
             walk-waiting        that commit reviewed, its walkthrough waiting for the approval, no pull request yet
  clean    --sandbox <dir> --seed <command> [--root <dir>] [--yes] [--even-live]
  each takes --repo <vera clone> (default: the clone this file is in)`;

class Refusal extends Error {}
const refuse = (why) => { throw new Refusal(why); };
const SLUG = /^[a-z0-9][a-z0-9-]{0,62}$/;
const isDir = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };
const exists = (p) => { try { fs.lstatSync(p); return true; } catch { return false; } };
const real = (p) => { try { return fs.realpathSync(p); } catch { return path.resolve(p); } };
const oneLine = (v, max = 120) => String(v).replace(/\s+/g, " ").trim().slice(0, max);
const quote = (p) => `'${String(p).replaceAll("'", `'\\''`)}'`;

// This tool as a printed line names it, so that the line runs in whatever folder it is typed.
const SELF = `node ${quote(__filename)}`;
// And what stands under a cleanup that names it so.
const ANYWHERE = `The cleanup runs from any folder, with the tool of ${path.join(__dirname, "..")}. If that checkout is gone, run it with the tool of another one, of this clone or of a separate one`;
// What already stands under a name: a hub folder of either channel, or the record of a seed. Every step that takes a name looks here.
const takenBy = (root, name) => [path.join(root, "_hub", name), path.join(root, "_hub-canary", name), path.join(root, "_hub-seeds", `${name}.json`)].find(exists);
// Why `seed` refuses a name beside that, or "": its form, or a command or a branch of the sandbox as last fetched. `prepare`
// says it and goes on, since a run from the first message can take such a name.
const COMMAND = /^[a-z]{3,10}$/;
const formOf = (name) => (COMMAND.test(name) ? "" : `${oneLine(name, 60)} is no command name: 3 to 10 lower-case letters, the width the sandbox's help gives a name`);
function heldIn(sandbox, name) {
  if (gitOk(sandbox, "cat-file", "-e", `origin/main:src/commands/${name}.js`)) return `the sandbox has a command ${name} already`;
  const branch = `feat/notes-${name}`;
  return git(sandbox, "branch", "-a", "--list", branch, `origin/${branch}`) ? `the sandbox has a branch ${branch} already` : "";
}
// Or its place, at a point that puts a command into the list: a seed adds its line under another one. `seed` reads the list
// itself (placeOf), with the line its fixture captured; here the commands' files stand for it, which needs no fixture.
const wouldBeFirst = (name, first) => `${name} would be the first command of the list: take a name after ${first}`;
function beforeAll(sandbox, name) {
  let names = [];
  try { names = git(sandbox, "ls-tree", "--name-only", "origin/main:src/commands").split("\n").filter((f) => f.endsWith(".js")).map((f) => f.slice(0, -3)).sort(); } catch {}
  return names.length && name < names[0] ? wouldBeFirst(name, names[0]) : "";
}

// What a program here waits for (GitHub's checks, the network, a whole suite) ends within the hour, or the program is killed.
const HOUR = 3600000;
function git(cwd, ...args) {
  return execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: HOUR, killSignal: "SIGKILL" }).trim();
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
  const hub = path.join(root, c.hubs, o.name), taken = takenBy(root, o.name);
  if (taken) refuse(`${taken} exists already: take another name, or clean the earlier run up first`);
  const settingsFile = path.join(sandbox, ".claude", "settings.local.json");
  let settings = {};
  if (exists(settingsFile)) {
    try { settings = JSON.parse(fs.readFileSync(settingsFile, "utf8")); } catch { settings = null; }
    if (!settings || typeof settings !== "object" || Array.isArray(settings)) refuse(`${settingsFile} is no JSON object: fix it by hand, nothing was changed`);
  }
  // A folder of its own for each run: the cleanup of one would take a shared copy from the hub that still reads it. The hash
  // is that of the hub folder, which no two runs share; the channel and the name before it are for who reads the path.
  const own = createHash("sha256").update(path.join(real(root), c.hubs, o.name)).digest("hex").slice(0, 8);
  const frozen = path.resolve(o.dir || path.join(os.tmpdir(), `vera-sandbox-run-${sha.slice(0, 12)}-${c.plugin || "stable"}-${o.name}-${own}`));
  const standing = worktrees(repo).find((w) => real(w.path) === real(frozen));
  if (standing && (standing.head !== sha || !standing.detached)) refuse(`${frozen} is a worktree that does not stand detached at ${sha}`);
  if (standing && o.dir) refuse(`${frozen} is a frozen copy already, and the cleanup of the run it was made for removes it: name a folder that is not there yet, or leave --dir out`);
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
  // `clean` refuses to remove the copy it runs from: run from the frozen copy, this tool cannot name itself for it. The
  // clone is named by its main worktree: the tool of a separate clone finds the copy by it, also once this checkout is gone.
  const inside = real(frozen) === real(path.join(__dirname, "..")), clone = ` --repo ${quote(worktrees(repo)[0].path)}`;
  const unseedable = formOf(o.name) || (gitOk(sandbox, "rev-parse", "--git-dir") ? heldIn(sandbox, o.name) : ""), early = unseedable ? "" : beforeAll(sandbox, o.name);
  const cleanup = `  ${inside ? "node tools/sandbox-run.cjs" : SELF} clean --sandbox ${quote(main || sandbox)} --hub ${quote(hub)} --frozen ${quote(frozen)}${clone}`;
  console.log([
    `commit: ${sha}`,
    `frozen copy: ${frozen}${standing ? " (it stood there already)" : ""}`,
    `settings: ${settingsFile} turns vera@mco and vera-canary@mco off`,
    `hub folder: ${hub}`,
    ...(unseedable ? [`note: a run from the first message can use this name, \`seed\` refuses it: ${unseedable}`] : []),
    ...(early ? [`note: a run from the first message and \`seed decided\` can use this name, the other points of \`seed\` refuse it: ${early}`] : []),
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
    `  ${SELF} evidence --hub ${quote(hub)} --commit ${sha}${o.canary ? " --canary" : ""}${clone}`,
    cleanup,
    ...(main ? [
      ...(branch ? [`${cleanup} --branch ${quote(branch)}`] : []),
      `${sandbox} is a linked worktree of ${main}, so the cleanup names that clone: it works before and after the workspace is removed.`,
      ...(branch ? [`The second line also deletes the workspace's branch ${branch}: it is refused, and removes nothing, while a worktree still holds that branch.`] : []),
    ] : []),
    `${inside ? "Run the cleanup at the root of another checkout of this repository, of this clone or of a separate one" : ANYWHERE}, never with the frozen copy's own tool, which refuses to remove the copy it runs from.`,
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
  // A name is taken by a command, by a branch that holds it as a word, and by what stands under it.
  const free = CANDIDATES.find((n) => !taken.includes(n) && !new RegExp(`(^|[^a-z0-9])${n}([^a-z0-9]|$)`, "m").test(branches)
    && !takenBy(root, n));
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
  // The start page sends an answer to each of its questions at once (canary/skills/hub/scripts/startserve.cjs).
  if (a.kind === "start") return (Array.isArray(a.answers) ? a.answers : []).map((one) => typeof one?.id !== "string" ? "not readable" : `${code(one.id)} ${one.open === true ? "open" : `"${oneLine(one.option)}" by ${oneLine(one.by, 20)}`}${one.text ? " with own words" : ""}`).join("; ") || "no answers";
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
    // cleanup.md, "Closing the hub": report.md is saved at step 2, closed: true is step 3, the report in the chat step 4, the question about the follow-ups step 5.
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
    const theirs = execFileSync("git", ["show", `${sha}:${c.templates}/${file}`], { cwd: repo, stdio: ["ignore", "pipe", "pipe"], maxBuffer: 1 << 28, timeout: HOUR, killSignal: "SIGKILL" });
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
    return a.kind === "start" ? `- ${when} start: ${heldBy(a)}, ${text}` : `- ${when} ${oneLine(a.kind, 20)} \`${oneLine(a.ref, 80)}\`: ${heldBy(a)}, ${talk}, ${text}`;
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
  if (o.sandbox && o.seed !== undefined && !o.hub && !o.frozen && o.branch === undefined && !o["force-branch"]) return cleanSeed(o);
  if (!o.sandbox || !o.hub || !o.frozen || o.seed !== undefined) return null;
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

// ---- seed: the state a hub left at a point, for a new session to resume.
const SEEDS = path.join(__dirname, "sandbox-seeds");
const POINTS = ["decided", "merge-waiting", "review-waiting", "walk-waiting"];
const pad = (n) => String(n).padStart(2, "0");
const localTime = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
const tool = (bin, args, cwd) => execFileSync(bin, args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 1 << 26, timeout: HOUR, killSignal: "SIGKILL" }).trim();
const said = (e) => oneLine(`${e.stdout || ""} ${e.stderr || e.message}`, 300);

function fixtureOf(point) {
  const dir = path.join(SEEDS, point);
  try { return { dir, ...JSON.parse(fs.readFileSync(path.join(dir, "fixture.json"), "utf8")) }; }
  catch { refuse(`${point} has no fixture under ${SEEDS}`); }
}
// The pairs that turn the fixture's values into this seed's: [captured, new], the longest captured value first, so that
// a short hash never rewrites the start of a long one. A value the seed does not have yet is left out.
function pairsOf(captured, now) {
  const named = { ...now, branch: now.name && captured.branch ? captured.branch.replace(captured.name, now.name) : undefined };
  const pairs = Object.keys(captured).filter((k) => k !== "tests" && typeof captured[k] === "string" && typeof named[k] === "string" && named[k]).map((k) => [captured[k], named[k]]);
  for (const k of ["head", "base"]) if (captured[k] && now[k]) pairs.push([captured[k].slice(0, 7), now[k].slice(0, 7)]);
  if (captured.pr && now.pr) pairs.push([`pull/${captured.pr}`, `pull/${now.pr}`], [`#${captured.pr}`, `#${now.pr}`]);
  // How many tests the whole suite holds: the count the captured worker reported is the one of the sandbox as it was.
  if (captured.tests && now.tests) pairs.push([`${captured.tests} tests`, `${now.tests} tests`], [`${captured.tests} pass`, `${now.tests} pass`]);
  return pairs.filter(([a, b]) => a !== b).sort((a, b) => b[0].length - a[0].length);
}
const retarget = (text, pairs) => pairs.reduce((t, [a, b]) => t.split(a).join(b), text);
// The forms of a command that counts a word: a fixture whose texts hold them names them as it does the name.
const formsOf = (name) => ({ title: name[0].toUpperCase() + name.slice(1), upper: name.toUpperCase(), singular: name.slice(0, -1) });
// Code under another command's name: where spaces follow the name, as in a line of the help or in a pattern a test holds
// against it (` {3}`), the column stays as wide.
const renamed = (text, was, is) => {
  const gap = (n) => Math.max(1, was.length + n - is.length);
  return text.replace(new RegExp(`${was}( {2,})`, "g"), (_, s) => is + " ".repeat(gap(s.length))).replace(new RegExp(`${was} \\{(\\d+)\\}`, "g"), (_, n) => `${is} {${gap(Number(n))}}`).split(was).join(is);
};
// Where the line that registers the command goes among the lines of its shape, in alphabetical order: { at, before },
// the index to insert at and the name on the line above it. `shape` is the captured line with the name as ([a-z0-9-]+).
function placeOf(lines, capturedLine, capturedName, name) {
  const shape = new RegExp(`^${capturedLine.split(capturedName).map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("([a-z0-9-]+)")}$`);
  const same = lines.map((l, i) => ({ i, m: shape.exec(l) })).filter((x) => x.m && x.m.slice(1).every((n) => n === x.m[1]));
  if (!same.length) refuse("the sandbox no longer registers its commands on lines as the fixture's: capture a new fixture");
  if (same.some((x) => x.m[1] === name)) refuse(`the sandbox already registers a command ${name}`);
  const above = same.filter((x) => x.m[1] < name).pop();
  if (!above) refuse(wouldBeFirst(name, same[0].m[1]));
  return { at: above.i + 1, before: above.m[1] };
}
// A walkthrough whose file:line still names what it named: `was(file)` gives the lines of a file at the captured head,
// re-targeted, and `is(file)` at the new one. A line moves to the nearest line of the same text; one within a line of the
// registered line moves with it, since its neighbours there are other commands now.
function reanchor(walk, was, is, registered) {
  const moved = (file, line) => {
    const then = was(file), now = is(file);
    if (registered && file === registered.file && Math.abs(line - registered.was) <= 1) return registered.is + (line - registered.was);
    const text = then[line - 1];
    const found = now.map((t, i) => (t === text ? i + 1 : 0)).filter(Boolean).sort((a, b) => Math.abs(a - line) - Math.abs(b - line))[0];
    if (text === undefined || !found) refuse(`${file}:${line} of the fixture's walkthrough is no longer in the sandbox: capture a new fixture`);
    return found;
  };
  for (const step of rows(walk.flow)) step.line = moved(step.file, step.line);
  for (const edge of rows(walk.edges)) for (const step of rows(edge.steps)) step.line = moved(step.file, step.line);
  for (const test of rows(walk.tests)) test.line = moved(test.file, test.line);
  for (const part of rows(walk.guide).flatMap((g) => rows(g.parts))) {
    const from = moved(part.file, part.from);
    for (const note of rows(part.notes)) note.line += from - part.from;
    [part.to, part.from] = [part.to + from - part.from, from];
  }
  return walk;
}
// The hub folder of a point, from the fixture and the values of this seed, with no program run: the files the hub
// wrote, re-targeted, and state.js with the template's head comment. What a script makes is added by the caller.
function buildHub(fixture, hub, repo, now, pairs) {
  const templates = path.join(repo, "skills", "hub", "templates");
  for (const d of ["specs", "handoff", "walkthroughs", "reviews"]) fs.mkdirSync(path.join(hub, d), { recursive: true });
  for (const f of fs.readdirSync(templates)) if (f !== "state.js") fs.copyFileSync(path.join(templates, f), path.join(hub, f));
  const from = path.join(fixture.dir, "hub");
  const copy = (rel) => {
    const src = path.join(from, rel);
    if (fs.statSync(src).isDirectory()) { fs.mkdirSync(path.join(hub, rel), { recursive: true }); for (const f of fs.readdirSync(src)) copy(path.join(rel, f)); return; }
    if (rel === "state.js" || rel.startsWith("walkthroughs")) return;
    let text = retarget(fs.readFileSync(src, "utf8"), pairs);
    // An answer the page stored: as old as the step it answered, counted back from now.
    if (/^answers\/.*\.json$/.test(rel.split(path.sep).join("/"))) { const a = JSON.parse(text); a.at = now.at - (fixture.captured.at - a.at); text = JSON.stringify(a); }
    fs.writeFileSync(path.join(hub, rel), text);
  };
  for (const f of fs.readdirSync(from)) copy(f);
  // One text of protocol.md serves the points of one run, and a task spec is its task part and the protocol, as the hub writes it.
  const protocol = retarget(fs.readFileSync(path.join(fixture.dir, "..", fixture.protocol || "merge-waiting", "hub", "protocol.md"), "utf8"), pairs);
  fs.writeFileSync(path.join(hub, "protocol.md"), protocol);
  const tasks = path.join(fixture.dir, "task");
  if (isDir(tasks)) for (const f of fs.readdirSync(tasks)) fs.writeFileSync(path.join(hub, "specs", f), retarget(fs.readFileSync(path.join(tasks, f), "utf8"), pairs) + protocol);

  const state = run(retarget(fs.readFileSync(path.join(from, "state.js"), "utf8"), pairs)).HUB_STATE;
  const stamp = new Date(now.at), minutes = (l) => { const m = /^(\d\d):(\d\d)/.exec(l); return m ? m[1] * 60 + Number(m[2]) : null; };
  // The log's times move with the clock: the newest line is now, and each other line as long before it as it was.
  const newest = minutes(state.log[0] || "");
  state.log = state.log.map((l) => { const at = minutes(l); if (at === null || newest === null) return l; const t = new Date(stamp.getTime() - ((newest - at + 1440) % 1440) * 6e4); return `${pad(t.getHours())}:${pad(t.getMinutes())}${l.slice(5)}`; });
  Object.assign(state, { updatedAt: localTime(stamp), baseSha: now.base.slice(0, 7), runId: now.runId, hubWorktree: now.hubWorktree, hubWorktreeOldName: now.oldName, hubWorktreeOldNameMode: now.oldNameMode, lastMsgId: now.lastMsgId || "" });
  const item = rows(state.lanes).flatMap((l) => rows(l.items)).find((i) => i.id === fixture.captured.item);
  if (now.pr) Object.assign(item, { pr: now.pr, prUrl: now.prUrl, head: now.head.slice(0, 7), reviewHead: now.head, reviewedDiff: now.diff, walkDiff: now.diff, mergeAsked: now.head.slice(0, 7) });
  if (now.dispatch) Object.assign(state.workers[0], { dispatch: now.dispatch, path: now.workerPath, worktree: path.basename(now.workerPath) });
  const head = fs.readFileSync(path.join(templates, "state.js"), "utf8").split("window.HUB_STATE")[0];
  fs.writeFileSync(path.join(hub, "state.js"), `${head}window.HUB_STATE = ${JSON.stringify(state, null, 2)};\n`);
  return state;
}

async function seed(o, repo) {
  const point = o._[0];
  if (!point || !o.sandbox || !o.name) return null;
  if (!POINTS.includes(point)) refuse(`${oneLine(point, 40)} is no point: ${POINTS.join(", ")}`);
  if (formOf(o.name)) refuse(formOf(o.name));
  if (!o.from) refuse("name the terminal the Run is made as, --from <terminal handle>: a terminal of the sandbox that runs no hub, never the session of a hub");
  const fixture = fixtureOf(point), cap = fixture.captured;
  const { sandbox, root } = sandboxOf(o);
  const hub = path.join(root, "_hub", o.name), record = path.join(root, "_hub-seeds", `${o.name}.json`);
  const scripts = path.join(repo, "skills", "hub", "scripts");
  if (!exists(path.join(scripts, "statecheck.cjs"))) refuse(`${repo} holds no skills/hub/scripts: name the copy under test with --repo`);
  const taken = takenBy(root, o.name);
  if (taken) refuse(`${taken} exists already: take another name, or clean the earlier seed up first`);
  const main = mainCloneOf(sandbox) || sandbox, branch = `feat/notes-${o.name}`;
  try { git(sandbox, "fetch", "origin"); } catch (e) { refuse(`git fetch origin failed in ${sandbox}: ${said(e)}`); }
  const held = heldIn(sandbox, o.name);
  if (held) refuse(held);
  // A file of the captured commit under the new name, and the line that registers the command: its place in the list is
  // looked up here, where nothing is made yet, and once more below in the workspace's own file.
  const names = [[cap.name, o.name]], forms = pairsOf({ title: cap.title, upper: cap.upper, singular: cap.singular }, formsOf(o.name));
  const shown = (file) => retarget(renamed(git(main, "show", `${cap.head}:${file}`), cap.name, o.name), forms);
  const reg = fixture.change && fixture.change.registered;
  let line;
  if (reg) {
    if (!gitOk(main, "cat-file", "-e", `${cap.head}^{commit}`)) git(main, "fetch", "origin", cap.fetch);
    line = shown(reg.file).split("\n")[reg.line - 1];
    placeOf(git(main, "show", `origin/main:${reg.file}`).split("\n"), line, o.name, o.name);
  }
  let slug, repoId, row;
  try {
    slug = tool("gh", ["repo", "view", "--json", "nameWithOwner", "-q", ".nameWithOwner"], sandbox);
    repoId = JSON.parse(tool("orca", ["repo", "list", "--json"])).result.repos.find((r) => real(r.path) === real(main)).id;
    row = JSON.parse(tool("orca", ["worktree", "list", "--repo", `id:${repoId}`, "--json"])).result.worktrees.find((w) => real(w.path) === real(sandbox));
  } catch (e) { refuse(`gh or orca does not know ${sandbox}: ${said(e)}`); }
  if (!row) refuse(`${sandbox} is no workspace of Orca: the hub that resumes there needs one`);
  const now = { name: o.name, ...formsOf(o.name), hub, hubWorktree: sandbox, oldName: row.displayName, oldNameMode: row.displayNameMode || "fixed", owner: tool("gh", ["api", "user", "-q", ".login"], sandbox),
    base: git(sandbox, "rev-parse", "origin/main"), date: localTime(new Date()).slice(0, 10) };
  // The record first: a seed that is cut short is still cleaned up by its name.
  const made = { point, name: o.name, sandbox: main, repo: slug, hub, started: new Date().toISOString() };
  const keep = (more) => { Object.assign(made, more); fs.mkdirSync(path.dirname(record), { recursive: true }); fs.writeFileSync(record, `${JSON.stringify(made, null, 2)}\n`); };
  keep(fixture.change ? { branch } : {});
  const say = (what) => console.log(`${localTime(new Date()).slice(11)} ${what}`);
  const node = (file, ...args) => tool(process.execPath, [file, ...args]);

  // A point with a change has a commit and a worker; one whose captured item had a pull request pushes and opens it too.
  if (fixture.change) {
    const created = tool("orca", ["worktree", "create", "--name", branch.replace("/", "-"), "--repo", `id:${repoId}`, "--base-branch", "origin/main", "--branch", branch, "--parent-worktree", `path:${sandbox}`, "--json"]);
    const tree = worktrees(main).find((w) => real(w.path) === real((/"path"\s*:\s*"([^"]+)"/.exec(created) || [])[1] || ""));
    if (!tree) refuse(`Orca named no workspace it made: ${oneLine(created, 200)}`);
    now.workerPath = tree.path; keep({ workerPath: tree.path });
    // Orca gives a name of its own where it knew the branch before: the task spec has the worker rename it, so the seed does.
    if (tree.branch !== branch) { keep({ madeBranch: tree.branch }); git(tree.path, "branch", "-m", branch); }
    say(`workspace ${tree.path}`);
    // The change: the files the captured commit added, under the new name, and its line in the list of commands.
    for (const file of fixture.change.added) { const to = path.join(tree.path, retarget(file, names)); fs.mkdirSync(path.dirname(to), { recursive: true }); fs.writeFileSync(to, `${shown(file)}\n`); }
    const list = path.join(tree.path, reg.file), lines = fs.readFileSync(list, "utf8").split("\n"), place = placeOf(lines, line, o.name, o.name);
    lines.splice(place.at, 0, line);
    fs.writeFileSync(list, lines.join("\n"));
    now.before = place.before;
    // Lines the change put into a text, as into the README: under the line that stood above them, a blank line between.
    for (const { file, line, count } of [fixture.change.inserted || []].flat()) {
      const to = path.join(tree.path, file), then = shown(file).split("\n"), is = fs.readFileSync(to, "utf8").split("\n"), above = is.indexOf(then[line - 3]);
      if (above < 0) refuse(`${file} of the sandbox no longer holds the line above the fixture's: capture a new fixture`);
      is.splice(above + 2, 0, ...then.slice(line - 1, line - 1 + count));
      fs.writeFileSync(to, is.join("\n"));
    }
    // The change's own tests, as its worker ran them last: a fixture the sandbox has outgrown stops here, before a push.
    const tests = fixture.change.added.filter((f) => f.startsWith("tests/")).map((f) => retarget(f, names));
    try { tool(process.execPath, ["--test", ...tests], tree.path); } catch (e) { refuse(`the fixture's change does not pass its tests on the sandbox's main: ${said(e)}`); }
    // Then the whole suite, as protocol rule 5 has the worker run it on the final head: its count goes where the fixture's stood.
    let suite;
    try { suite = tool(process.execPath, ["--test"], tree.path); } catch (e) { refuse(`the sandbox's suite does not pass with the fixture's change: ${oneLine((e.stdout || "").split("\n").filter((l) => /^(not ok|✖)/.test(l.trim())).join("; ") || e.message, 300)}`); }
    now.tests = (/^(?:ℹ|#) tests (\d+)$/m.exec(suite) || [])[1];
    if (!now.tests) refuse("node --test printed no count of its tests");
    say(`node --test passes, ${now.tests} tests`);
    git(tree.path, "add", "-A"); git(tree.path, "commit", "-m", retarget(fixture.change.subject, names));
    now.head = git(tree.path, "rev-parse", "HEAD");
    say(`commit ${now.head}`);
    // The hub folder, with the walkthrough at that commit: walkcheck.cjs reads it against git and writes its diff.
    let pairs = pairsOf(cap, now);
    fs.mkdirSync(path.join(hub, "walkthroughs"), { recursive: true });
    for (const f of ["walkcheck.cjs", "diffhash.cjs"]) fs.copyFileSync(path.join(repo, "skills", "hub", "templates", f), path.join(hub, f));
    const walk = run(retarget(fs.readFileSync(path.join(fixture.dir, "hub", "walkthroughs", `${cap.item}-w1.js`), "utf8"), pairs)).HUB_WALK;
    const back = Object.fromEntries(fixture.change.added.map((f) => [retarget(f, names), f]));
    const was = (file) => shown(back[file] || file).split("\n"), is = (file) => fs.readFileSync(path.join(tree.path, file), "utf8").split("\n");
    reanchor(walk, was, is, { file: reg.file, was: reg.line, is: place.at + 1 });
    const data = path.join(hub, "walkthroughs", `${cap.item}-w1.js`);
    fs.writeFileSync(data, `window.HUB_WALK = ${JSON.stringify(walk, null, 1)};\n`);
    try { node(path.join(hub, "walkcheck.cjs"), data, tree.path, "origin/main"); } catch (e) { refuse(`walkcheck.cjs does not pass the fixture's walkthrough at ${now.head}: ${said(e)}`); }
    now.diff = node(path.join(hub, "diffhash.cjs"), tree.path, "origin/main", "HEAD");
    say(`walkcheck ok, changed-lines hash ${now.diff}`);
    if (cap.pr) {
      git(tree.path, "push", "-u", "origin", "HEAD");
      const body = path.join(hub, "pr-body.md");
      fs.writeFileSync(body, retarget(fs.readFileSync(path.join(fixture.dir, "pr-body.md"), "utf8"), pairs));
      now.prUrl = tool("gh", ["pr", "create", "--base", "main", "--assignee", now.owner, "--title", retarget(fixture.change.subject, names), "--body-file", body], tree.path).split("\n").pop();
      fs.rmSync(body);
      now.pr = Number(now.prUrl.split("/").pop());
      if (!Number.isInteger(now.pr)) refuse(`gh pr create printed no pull request: ${oneLine(now.prUrl)}`);
      keep({ pr: now.pr, head: now.head });
      say(`pull request ${now.prUrl}`);
      try { say(`checks ${node(path.join(scripts, "checkswait.cjs"), tree.path, String(now.pr))}`); }
      catch (e) {
        // Another pull request merged meanwhile: the checks of this head still decide, and the branch stays behind, as that
        // of any pull request whose merge waited does. The hub that resumes updates it at the merge.
        if (!String(e.stdout).startsWith("behind:")) refuse(`the checks of #${now.pr} did not pass: ${said(e)}`);
        try { tool("gh", ["pr", "checks", String(now.pr), "--watch", "--fail-fast"], tree.path); } catch (e2) { refuse(`the checks of #${now.pr} did not pass: ${said(e2)}`); }
        say("checks passed at that head, and the branch is behind main: the hub updates it at the merge");
      }
    }
    // The Run, and the worker: a real session in the workspace, told that the work is done, which reports it, or before
    // the pull request asks for the review and waits for the answer.
    now.runId = (/run_[0-9a-f]+/.exec(tool("orca", ["orchestration", "run-create", "--objective", `notes ${o.name}`, "--from", o.from, "--json"])) || [])[0];
    if (!now.runId) refuse("orca orchestration run-create named no Run");
    keep({ runId: now.runId });
    pairs = pairsOf(cap, now);
    buildHub(fixture, hub, repo, { ...now, at: Date.now() }, pairs);
    try { node(path.join(scripts, "allow.cjs"), "write", tree.path, "low", "main"); } catch (e) { say(`allow.cjs: ${said(e)}`); }
    const brief = path.join(hub, "seed-worker.md");
    fs.writeFileSync(brief, retarget(fs.readFileSync(path.join(fixture.dir, "worker-brief.md"), "utf8"), pairs) + fs.readFileSync(path.join(hub, "specs", `${cap.item}.md`), "utf8"));
    const started = tool("orca", ["orchestration", "worker-start", "--spec-file", brief, "--task-title", `${cap.item}: notes ${o.name}`, "--worktree", `path:${tree.path}`, "--agent", fixture.worker.agent, "--model", fixture.worker.model, "--effort", fixture.worker.effort, "--run", now.runId, "--from", o.from, "--json"]);
    now.dispatch = (/"dispatchId"\s*:\s*"([^"]+)"/.exec(started) || /(ctx_[0-9a-f]+)/.exec(started) || [])[1];
    if (!now.dispatch) refuse(`orca orchestration worker-start named no dispatch: ${oneLine(started, 300)}`);
    keep({ dispatch: now.dispatch });
    const last = cap.pr ? "worker_done" : "question";
    say(`worker ${now.dispatch}: waiting for its ${last === "question" ? "ask for the review" : last}`);
    for (const end = Date.now() + 6e5; ;) {
      const inbox = JSON.parse(tool("orca", ["orchestration", "inbox", "--terminal", `run:${now.runId}`, "--limit", "50", "--json", "--full"])).result.messages;
      const done = inbox.find((m) => m.type === last && String(m.payload).includes(now.dispatch));
      if (done && cap.pr && !String(done.payload).includes("succeeded")) refuse(`the worker reported ${oneLine(done.payload)}: ${oneLine(done.body, 200)}`);
      // Nobody has read the ask at a point that comes before the hub's step for it: the hub that resumes finds it in its inbox.
      if (done && !cap.pr && !cap.askId) break;
      if (done) {
        if (cap.askId) now.askId = done.id;
        now.lastMsgId = inbox.sort((a, b) => b.sequence - a.sequence)[0].id;
        // The hub that was here read that report: so does the terminal that holds the Run, or Orca delivers it again to the hub that resumes.
        try { tool("orca", ["orchestration", "check", "--run", now.runId, "--terminal", o.from]); } catch (e) { say(`the report stays unread, and the hub that resumes is told of it once more: ${said(e)}`); }
        break;
      }
      if (Date.now() > end) refuse(`the worker sent no ${last} within 10 minutes: read its terminal in ${tree.path}`);
      await new Promise((r) => setTimeout(r, 5000));
    }
    fs.rmSync(brief);
  } else {
    now.runId = (/run_[0-9a-f]+/.exec(tool("orca", ["orchestration", "run-create", "--objective", `notes ${o.name}`, "--from", o.from, "--json"])) || [])[0];
    if (!now.runId) refuse("orca orchestration run-create named no Run");
    keep({ runId: now.runId });
  }
  buildHub(fixture, hub, repo, { ...now, at: Date.now() }, pairsOf(cap, now));
  let checked;
  try { checked = node(path.join(scripts, "statecheck.cjs"), hub); } catch (e) { refuse(`statecheck.cjs refuses the seeded state.js: ${said(e)}`); }
  say(`statecheck ${checked.split("\n")[0]}`);
  keep({ done: new Date().toISOString() });
  console.log([`seeded: ${point} at ${hub}`, "", `Close the terminal ${o.from} first: it holds the Run, and a hub that resumes beside it tells the developer that an earlier session is still open.`, "", "Then, in a terminal of the sandbox, type:", `  cd ${quote(sandbox)}`, `  claude --plugin-dir ${quote(repo)}`, `  /vera:hub ${o.name}`, "",
    "Afterwards:", `  ${SELF} clean --sandbox ${quote(main)} --seed ${o.name} --root ${quote(root)} --yes`, `${ANYWHERE}.`].join("\n"));
  return 0;
}

// What a seed made, by its record, and nothing that record does not name.
function cleanSeed(o) {
  const { sandbox, root } = sandboxOf(o);
  if (!COMMAND.test(o.seed)) refuse(`${oneLine(o.seed, 60)} is no command name`);
  const record = path.join(root, "_hub-seeds", `${o.seed}.json`);
  let made;
  try { made = JSON.parse(fs.readFileSync(record, "utf8")); } catch { refuse(`no seed ${o.seed} was made here: ${record} is not there, and this tool removes only what its record names`); }
  const hub = path.join(root, "_hub", o.seed), plan = [];
  if (made.name !== o.seed || real(made.hub) !== real(hub)) refuse(`${record} names another seed`);
  if (made.branch && made.branch !== `feat/notes-${o.seed}`) refuse(`${record} names a branch that is not the seed's`);
  const pid = exists(hub) ? liveSync(hub) : 0;
  if (pid && !o["even-live"]) refuse(`sync.pid of ${hub} names the live process ${pid}: close the hub first, or pass --yes --even-live`);
  if (made.pr) {
    let pr;
    try { pr = JSON.parse(tool("gh", ["pr", "view", String(made.pr), "--repo", made.repo, "--json", "state,headRefName"])); } catch (e) { refuse(`gh does not answer for #${made.pr}: ${said(e)}`); }
    if (pr.headRefName !== made.branch) refuse(`#${made.pr} is a pull request of ${oneLine(pr.headRefName, 80)}, not of ${made.branch}`);
    if (pr.state === "OPEN") plan.push({ what: `the open pull request #${made.pr} of ${made.repo} (closed, not merged)`, remove: () => tool("gh", ["pr", "close", String(made.pr), "--repo", made.repo]) });
  }
  if (made.workerPath && exists(made.workerPath)) plan.push({ what: `the worker's workspace ${made.workerPath}`, remove: () => { try { tool("orca", ["worktree", "rm", "--worktree", `path:${made.workerPath}`, "--force"]); } catch { git(sandbox, "worktree", "remove", "--force", made.workerPath); } } });
  if (made.branch) {
    if (gitOk(sandbox, "ls-remote", "--exit-code", "--heads", "origin", made.branch)) plan.push({ what: `the branch ${made.branch} on GitHub`, remove: () => git(sandbox, "push", "origin", "--delete", made.branch) });
    if (gitOk(sandbox, "rev-parse", "--verify", "--quiet", `refs/heads/${made.branch}`)) plan.push({ what: `the sandbox's local branch ${made.branch}`, remove: () => git(sandbox, "branch", "-D", made.branch) });
  }
  if (exists(hub)) plan.push({ what: `the hub folder ${hub}`, remove: () => fs.rmSync(hub, { recursive: true, force: true }) });
  plan.push({ what: `the record ${record}`, remove: () => fs.rmSync(record) });
  let failed = 0;
  for (const step of plan) {
    if (!o.yes) { console.log(`would remove: ${step.what}`); continue; }
    try { step.remove(); console.log(`removed: ${step.what}`); }
    catch (e) { failed++; console.log(`failed: ${step.what}: ${said(e)}`); }
  }
  if (!o.yes) console.log("Nothing was removed: pass --yes to remove it.");
  return failed ? 1 : 0;
}

const COMMANDS = {
  prepare: [prepare, ["commit", "sandbox", "name", "dir", "root"], ["canary"]],
  name: [name, ["sandbox", "like", "root"], []],
  wait: [wait, ["hub", "for", "timeout", "every"], []],
  evidence: [evidence, ["hub", "commit", "out"], ["canary"]],
  clean: [clean, ["sandbox", "hub", "frozen", "branch", "seed", "root"], ["yes", "even-live", "force-branch"]],
  seed: [seed, ["sandbox", "name", "from", "root"], [], 1],
};

async function main(argv) {
  const usage = () => { console.error(USAGE); return 2; };
  const [command, values, flags, words = 0] = COMMANDS[argv[0]] || [];
  if (!command) return usage();
  // `words`: how many arguments stand before the options, as the point of a seed does.
  const o = parse(argv.slice(1 + words), [...values, "repo"], flags);
  if (!o || argv.slice(1, 1 + words).some((w) => w.startsWith("--"))) return usage();
  o._ = argv.slice(1, 1 + words);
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
module.exports = { CANDIDATES, KEPT, STATUSES, POINTS, conditionOf, parse, fixtureOf, pairsOf, retarget, placeOf, reanchor, renamed, buildHub };
