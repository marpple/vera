#!/usr/bin/env node
"use strict";
// Shows the developer a worker's uncommitted change before it is committed, and records what they approved: the review
// before each commit at very-low (references/code-review.md). The page is Plannotator's when it is installed; without it
// the hub shows the change in the chat and this keeps the same record. It installs nothing.
//   node <this skill's folder>/scripts/codereview.cjs tool
//   node <this skill's folder>/scripts/codereview.cjs start <hub> <item> <worktree> [--title <text>] [--run <runId>] [--chat]
//   node <this skill's folder>/scripts/codereview.cjs read <hub> <item>
//   node <this skill's folder>/scripts/codereview.cjs approve <hub> <item>
//   node <this skill's folder>/scripts/codereview.cjs void <hub> <item>
//   node <this skill's folder>/scripts/codereview.cjs stop <hub> [<item>]
//   node <this skill's folder>/scripts/codereview.cjs check <hub> <item> <worktree> origin/<base> [<head>]
//   node <this skill's folder>/scripts/codereview.cjs accept <hub> <item> <worktree> origin/<base>
//   node <this skill's folder>/scripts/codereview.cjs leave <hub> <item> <worktree> origin/<base>
// One change shown is one unit, numbered per item. What was shown is kept as a git tree of the whole worktree (changed,
// staged, and new files, without the ignored ones), so "commit exactly what was shown" can be checked: the commit's tree
// is that tree. The tree is made with a copy of the index: the worker's index, branch, and files stay as they are.
// tool prints "ok: <path>" or "missing: ...". start prints one of these, then "files:" with the lines added and removed:
//   "open: <url> (unit <n>)"    Plannotator shows the change; the same line again while that page shows the same change
//   "chat: (unit <n>) <why>"    there is no page: the hub shows the change in the chat
//   "nothing: ..."              the worktree has no uncommitted change
// or, when the developer already decided about this same change, what read prints.
// read prints what the developer decided in the page, and approve records an approval given in the chat:
//   "approved: unit <n>", "commit: <tree>"   the worker may commit exactly this tree
//   "annotated: unit <n>"                    they want changes
//   "pending: unit <n>, ..."                 no decision yet; an open page stays open
//   "closed: unit <n>, ..."                  the page ended without a decision, which is not an approval
//   "changed: unit <n>, ..."                 the worktree changed after it was shown or held: not approved, run start again
//   "held: unit <n>, ..."                    void set it aside: the developer took it back, or asked to wait, in the chat
// with "message:" and what they wrote in the page after it, when there is something. stop ends an open page.
// check prints "ok: <n> commits, each approved", or one "unapproved: <sha> <subject>" per commit of the branch that the
// developer did not approve and exits 1. A commit counts as approved when its tree was approved, or when its
// changed-lines hash was (templates/diffhash.cjs), which a rebase without a conflict keeps. accept records the commits
// the branch has now as accepted as they are: the ones made at another level. "cannot check: <reason>" and "refused: <reason>" exit 2.
// With --chat, start opens no page even when Plannotator is installed, and ends one that is open: the developer chose to
// approve in the chat.
// With --run, a decision in the page sends the Orca run a message, which wakes the hub; a page this script ended does not.
//   VERA_CODE_REVIEW_WAIT_MS: how long start waits for the page's address, 10000 by default; VERA_CODE_REVIEW_GRACE_MS:
//   how long read waits for a decision on its way from a page that is still open, 2000 by default (tests).
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const pages = require("./pagewatch.cjs");
const pn = require("./plannotator.cjs");

const ms = (name, byDefault) => Math.min(Math.max(Number(process.env[name]) || byDefault, 100), 60000);
const WAIT_MS = ms("VERA_CODE_REVIEW_WAIT_MS", 10000);
const GRACE_MS = ms("VERA_CODE_REVIEW_GRACE_MS", 2000);
const DIFFHASH = path.join(__dirname, "..", "templates", "diffhash.cjs");
const MAX = 256 * 1024 * 1024;

class Stop extends Error { constructor(word, why) { super(`${word}: ${why}`); } }
const refuse = why => { throw new Stop("refused", why); };
const cannot = why => { throw new Stop("cannot check", why); };
const USAGE = "usage: node codereview.cjs tool | start <hub> <item> <worktree> [--title <text>] [--run <runId>] [--chat] | read <hub> <item> | approve <hub> <item> | void <hub> <item> | stop <hub> [<item>] | check <hub> <item> <worktree> origin/<base> [<head>] | accept <hub> <item> <worktree> origin/<base> | leave <hub> <item> <worktree> origin/<base>";

// The objects this script makes (the blobs and tree of what it shows, and the commit it hashes) go into the hub folder,
// and git reads the repository's own beside them. A hub writes nothing into the repository: a Codex hub's sandbox would
// refuse it. Only this script's own git calls get this, never the page: an object the page staged must be the repo's.
let side = {};
function sideObjects(s, wt) {
  const own = path.join(s.dir, "objects");
  side = {}; // asked with this set, git would name the hub's folder as the repository's
  const repo = path.resolve(wt, git(wt, ["rev-parse", "--git-path", "objects"]));
  fs.mkdirSync(path.join(own, "info"), { recursive: true });
  // a file, not GIT_ALTERNATE_OBJECT_DIRECTORIES: git splits that variable at each colon of a path
  fs.writeFileSync(path.join(own, "info", "alternates"), `${repo}\n`);
  side = { GIT_OBJECT_DIRECTORY: own };
}

// The user's git config must not change an answer: what a command reads from it is pinned to git's default, by a flag or,
// where git has none, by one of these. An `add` is the exception: it stages as the worker's own would. A merge reads too many
// settings for that: see mergeAlone.
const DIFF_CONF = ["core.attributesFile=/dev/null", "core.bigFileThreshold=512m"];

function git(wt, args, env, conf = []) {
  const r = spawnSync("git", ["-c", "core.quotePath=false", ...conf.flatMap(c => ["-c", c]), "-C", wt, ...args], { encoding: "utf8", maxBuffer: MAX, env: { ...process.env, ...side, ...env } });
  if (r.error || r.status !== 0) throw Object.assign(new Error(`git ${args[0]} failed in ${wt}: ${String((r.error && r.error.message) || r.stderr).trim().split("\n")[0]}`), { status: r.status });
  return r.stdout.trim();
}

// The tree that git makes of two commits by itself, or null: made in `bare`, an empty repository that only borrows the objects
// (sideObjects), so that no setting and no merge driver of the user's or of this clone's decides it. The worktree's own
// .gitattributes still holds. The one of the home folder is read without a setting, so that is pinned.
function mergeAlone(wt, bare, a, b) {
  const none = { GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null", GIT_CONFIG_COUNT: undefined, GIT_CONFIG_PARAMETERS: undefined };
  const merge = ["merge-tree", "--write-tree", a, b];
  const alone = () => git(wt, merge, { ...none, GIT_DIR: bare, GIT_WORK_TREE: wt }, ["core.attributesFile=/dev/null"]).split("\n")[0];
  if (!fs.existsSync(bare)) {
    git(wt, ["init", "-q", "--bare", "--template=", `--object-format=${git(wt, ["rev-parse", "--show-object-format"])}`, bare], none);
    const shallow = path.resolve(wt, git(wt, ["rev-parse", "--git-path", "shallow"])); // where a shallow clone's history ends
    if (fs.existsSync(shallow)) fs.copyFileSync(shallow, path.join(bare, "shallow"));
  }
  try { return alone(); } catch (e) { if (e.status === 1) return null; } // 1: a conflict
  // An object is missing: in a partial clone git fetches what a merge reads, but only a merge made in the clone itself. What
  // that merge answers does not count; it looks for renames, which read the most files.
  try { git(wt, merge, {}, ["merge.renames=true", "merge.renameLimit=7000"]); } catch { /* a conflict, or nothing to fetch */ }
  try { return alone(); } catch { return null; }
}

// One item's reviews: <hub>/code-review/<item>/, with record.json, and for unit n u<n>.json (the page's decision), u<n>.out (what Plannotator printed),
// u<n>.log, u<n>.ended (this script ended the page), and the files of its keeper. `lock` is there while a command runs.
function store(hub, item) {
  const dir = path.join(hub, "code-review", item);
  const file = path.join(dir, "record.json");
  let data = null;
  try { data = JSON.parse(fs.readFileSync(file, "utf8")); } catch (e) { if (e.code !== "ENOENT") refuse(`${file} cannot be read: ${e.message}`); }
  data = { units: [], accepted: [], ...data };
  return {
    dir, data, item, last: data.units[data.units.length - 1] || null,
    result: n => path.join(dir, `u${n}.json`), log: n => path.join(dir, `u${n}.log`), out: n => path.join(dir, `u${n}.out`), ended: n => path.join(dir, `u${n}.ended`), watch: n => path.join(dir, `u${n}.watch`),
    save() { const tmp = `${file}.${process.pid}.tmp`; fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(tmp, JSON.stringify(data, null, 1) + "\n"); fs.renameSync(tmp, file); },
  };
}

// One command at a time for an item: every command but check reads record.json and writes it again. The lock is
// <item>/lock, made with the wx flag, which only one process can, and it holds its holder's pid. A command that finds it
// waits. It takes the lock over when the holder is gone, or when the lock is older than any command holds one; an empty
// lock, or one that cannot be read, is a holder's that has not written its pid yet, so only its age frees it. The
// takeover is a rename, which settles two waiters that reach the same stale file: one moves it, and the other finds
// nothing to move. It gives no more than that: a waiter paused between its look and its rename can still move a lock
// that another waiter has just made. run's lines are returned after the lock is released: the caller prints them and
// exits.
const LOCK_MS = Math.max(pages.longest(WAIT_MS), GRACE_MS) + 30000; // start waits that long for a page, read GRACE_MS for a decision
async function locked(hub, item, run) {
  const dir = path.join(hub, "code-review", item), lock = path.join(dir, "lock");
  fs.mkdirSync(dir, { recursive: true });
  for (;;) {
    try { fs.writeFileSync(lock, `${process.pid}\n`, { flag: "wx" }); break; } catch (e) { if (e.code !== "EEXIST") throw e; }
    let made, pid = 0;
    try { made = fs.statSync(lock).mtimeMs; } catch { continue; } // released just now
    try { pid = Number(fs.readFileSync(lock, "utf8")); } catch { /* no pid to read */ }
    const gone = Number.isInteger(pid) && pid > 0 && !pn.alive(pid);
    if (!gone && Date.now() - made <= LOCK_MS) { await pn.sleep(50); continue; }
    try { fs.renameSync(lock, `${lock}.${process.pid}`); } catch { continue; } // another waiter moved this file first
    fs.rmSync(`${lock}.${process.pid}`, { force: true });
  }
  try { return await run(); } finally {
    // only its own: a lock that names another pid is the command's that took this one over, and one that is gone stays gone
    try { if (Number(fs.readFileSync(lock, "utf8")) === process.pid) fs.rmSync(lock, { force: true }); } catch { /* gone */ }
  }
}

function worktreeOf(arg) {
  const wt = fs.existsSync(arg) ? fs.realpathSync(arg) : path.resolve(arg);
  let top = null;
  try { top = fs.realpathSync(git(wt, ["rev-parse", "--show-toplevel"])); } catch { /* not a repo */ }
  if (!top || top.normalize("NFC") !== wt.normalize("NFC")) refuse(`${arg} is not the top of a git worktree`);
  return wt;
}

const hashOf = (wt, base, head) => {
  const r = spawnSync(process.execPath, [DIFFHASH, wt, base, head], { encoding: "utf8", maxBuffer: MAX, env: { ...process.env, ...side } });
  return /^[0-9a-f]{40}$/.test(String(r.stdout).trim()) ? r.stdout.trim() : null;
};

// The worktree as it is now: { head, tree }, the tree being what `git add -A` and a commit would hold.
function snapshot(s, wt) {
  fs.mkdirSync(s.dir, { recursive: true });
  sideObjects(s, wt);
  const tmp = path.join(s.dir, `index.${process.pid}`);
  try {
    const index = path.resolve(wt, git(wt, ["rev-parse", "--git-path", "index"]));
    if (fs.existsSync(index)) {
      fs.copyFileSync(index, tmp);
      // git trusts an index entry only when it is older than the index file: the copy keeps the original's time
      const st = fs.statSync(index);
      fs.utimesSync(tmp, st.atime, st.mtime);
    }
    git(wt, ["add", "-A"], { GIT_INDEX_FILE: tmp });
    return { head: git(wt, ["rev-parse", "HEAD"]), tree: git(wt, ["write-tree"], { GIT_INDEX_FILE: tmp }) };
  } finally {
    fs.rmSync(tmp, { force: true });
    fs.rmSync(`${tmp}.lock`, { force: true });
  }
}

// The changed-lines hash of head → tree, as that of a commit: a commit object no branch names, which git removes later.
function treeHash(wt, head, tree) {
  const who = { GIT_AUTHOR_NAME: "vera", GIT_AUTHOR_EMAIL: "vera@localhost", GIT_COMMITTER_NAME: "vera", GIT_COMMITTER_EMAIL: "vera@localhost" };
  return hashOf(wt, head, git(wt, ["commit-tree", tree, "-p", head, "-m", "vera code review"], who));
}

function filesOf(wt, u) {
  const rows = git(wt, ["diff", "--numstat", "--no-renames", "--no-ext-diff", "--ignore-submodules=none", "--diff-algorithm=myers", "-O/dev/null", u.head, u.tree], {}, DIFF_CONF).split("\n").filter(Boolean).map(l => {
    const [add, del, ...name] = l.split("\t");
    return add === "-" ? `${name.join("\t")} (binary)` : `${name.join("\t")} +${add} -${del}`;
  });
  return ["files:", ...rows.slice(0, 40), ...(rows.length > 40 ? [`and ${rows.length - 40} more`] : [])];
}

// Plannotator prints its decision as it ends, into u<n>.out. Whoever looks first makes u<n>.json of it: the page's keeper, or a command of the hub.
function decisionOf(s, n) {
  let out = "";
  try { if (!fs.existsSync(s.result(n))) out = fs.readFileSync(s.out(n), "utf8"); } catch { /* no page, or its folder is gone */ }
  const line = out.split("\n").reverse().find(l => { try { return !!JSON.parse(l).decision; } catch { return false; } });
  if (line) pages.put(s.result(n), JSON.parse(line));
  const d = pages.json(s.result(n));
  return d && ["approved", "annotated", "dismissed"].includes(d.decision) ? d : null;
}

// Plannotator's review page names its own session at /api/diff, beside the whole patch.
async function sessionId(url) {
  const r = await pn.ask(url, "/api/diff", "GET", MAX);
  const m = r && r.status === 200 && r.body.match(/"serverSession"\s*:\s*"([^"]+)"/);
  return m ? m[1] : null;
}
// The mark is the worktree on the page's command line. A version before this had a process of its own in front of the page, with a token there.
const session = (s, u) => ({ pid: u.pid, born: u.born, mark: u.mark || u.token || s.result(u.n), url: u.url, shows: async () => { const id = u.session ? await sessionId(u.url) : null; return id && id === u.session; } });
// The record as a command of the hub takes it up. Where start was ended before it could write down the page that its keeper opened, the keeper's own file says it, in a moment.
async function taken(hub, item) {
  const s = store(hub, item), u = s.last, page = u && u.state === "shown" && !u.url && fs.existsSync(s.watch(u.n)) ? await pages.opened(s.watch(u.n), WAIT_MS) : {};
  if (page.url) Object.assign(u, page, { session: await sessionId(page.url) });
  return s;
}
const isOpen = async (s, u) => !!u.pid && pn.isOpen(session(s, u));
const unsure = async (s, u) => !!u.pid && ["unsure", "doubt"].includes(await pn.whose(session(s, u))); // still there, and not to be seen from here
const unseen = async (s, u) => `page may still be open, but ${await pn.unseen(session(s, u))}`;

// Ends a unit's page. The .ended file tells the page's keeper that the hub did it and needs no message.
async function endPage(s, u) {
  if (!await isOpen(s, u)) return true;
  fs.writeFileSync(s.ended(u.n), "");
  const ended = await pn.end(session(s, u));
  // a decision that came first is written just after Plannotator exits
  for (let i = 0; ended && i < 10 && !fs.existsSync(s.result(u.n)); i++) await pn.sleep(50);
  return ended;
}

const words = u => u.message ? ["message:", u.message] : [];
const same = (a, b) => a.head === b.head && a.tree === b.tree;

// What the record says about a unit, as read prints it.
function said(u) {
  if (u.state === "approved") return [`approved: unit ${u.n}`, `commit: ${u.tree}`, ...words(u)];
  if (u.state === "annotated") return [`annotated: unit ${u.n}`, ...words(u)];
  if (u.state === "changed") return [`changed: unit ${u.n}, the worktree changed after it was shown, so nothing is approved: run start again`, ...words(u)];
  if (u.state === "closed") return [`closed: unit ${u.n}, the page ended without a decision, which is not an approval`];
  if (u.state === "held") return [`held: unit ${u.n}, the developer took it back or asked to wait in the chat, so nothing is approved`, ...words(u)];
  return [`pending: unit ${u.n}, ${u.url ? "the page is still open with no decision yet" : "shown in the chat with no answer recorded yet"}`];
}

// Records an approval of unit u, when the worktree still holds what it showed.
function approveUnit(s, u, message) {
  let now = null;
  try { now = snapshot(s, u.worktree); } catch (e) { refuse(e.message); }
  Object.assign(u, same(now, u) ? { state: "approved", message } : { state: "changed", message });
  s.save();
}

// Takes the page's decision, if there is one, into the record. A dismissal is the page's Close, or this script's own exit.
function settle(s, u) {
  const d = decisionOf(s, u.n);
  if (!d) return false;
  const message = typeof d.message === "string" ? d.message.trim() : "";
  if (d.decision === "approved") approveUnit(s, u, message);
  else { Object.assign(u, d.decision === "annotated" ? { state: "annotated", message } : { state: "closed" }); s.save(); }
  return true;
}

async function start(hub, item, wtArg, opt) {
  await pages.again(hub);
  const wt = worktreeOf(wtArg), s = await taken(hub, item);
  let now;
  try { now = snapshot(s, wt); } catch (e) { refuse(e.message); }
  const last = s.last;
  if (last && last.state === "shown") {
    settle(s, last);
    if (last.state === "shown" && last.url && !opt.chat && same(last, now) && await isOpen(s, last)) {
      if (fs.existsSync(s.watch(last.n))) pages.own(s.watch(last.n)); // the page is this session's from now on
      s.save();
      return [`open: ${last.url} (unit ${last.n})`, ...filesOf(wt, last)];
    }
    if (last.state === "shown") {
      if (await unsure(s, last)) refuse(`unit ${last.n}'s ${await unseen(s, last)}`);
      if (!await endPage(s, last)) refuse(`unit ${last.n}'s page did not end when asked: ask the developer to close ${last.url}, then run start again`);
      if (!settle(s, last)) { last.state = "closed"; s.save(); }
    }
    // notes the developer wrote just now are not dropped for a newer change: the hub passes them on first
    if (last.state === "annotated") return said(last);
  }
  // An annotated change that comes back unchanged (the worker answered the notes) is shown again, as the next unit.
  if (last && same(last, now) && last.state === "approved") return said(last);
  if (now.tree === git(wt, ["rev-parse", "HEAD^{tree}"])) return [`nothing: ${wt} has no uncommitted change`];

  const u = { n: last ? last.n + 1 : 1, state: "shown", worktree: wt, ...now, hash: treeHash(wt, now.head, now.tree), at: new Date().toISOString() };
  for (const f of [s.result(u.n), s.ended(u.n), s.out(u.n), s.watch(u.n), s.log(u.n)]) fs.rmSync(f, { force: true });
  s.data.units.push(u);
  const bin = opt.chat ? null : pn.find();
  let why = opt.chat ? "the developer approves in the chat" : "Plannotator is not installed";
  if (bin) {
    s.save(); // before the page: a start that is ended meanwhile leaves the next one what it needs to find it
    const args = ["review", "--git", "--diff-type", "uncommitted", "--no-git-remote-check", "--gate", "--json", "--title", opt.title || `${item}: review before the commit`, wt];
    const page = await pages.opened(s.watch(u.n), WAIT_MS, pages.begin(s.watch(u.n), [__filename, "watch", hub, item, String(u.n), opt.run || "-"], { bin, args, cwd: wt, mark: wt, out: s.out(u.n) }));
    if (page.url) {
      Object.assign(u, page, { session: await sessionId(page.url) });
      s.save();
      return [`open: ${u.url} (unit ${u.n})`, ...filesOf(wt, u)];
    }
    why = `the page did not open: ${page.failed}`;
  }
  s.save();
  return [`chat: (unit ${u.n}) ${why}: show the change in the chat`, ...filesOf(wt, u)];
}

// The keeper of a page, detached: it starts Plannotator, keeps its decision, wakes the hub, and ends the page once its hub is gone (pagewatch.cjs).
function watch([hub, item, n, run, launch]) {
  const s = store(hub, item), unit = () => { const r = pages.json(path.join(s.dir, "record.json")), u = r && r.units[r.units.length - 1]; return u && u.n === Number(n) ? u : null; }; // a newer unit took the place of an older one's page
  // Once the hub read the decision, a late message would only make it read the same approval again. None either when the hub ended the page itself.
  // A unit closed with no dismissal in its page is one that read could not see: its decision is news.
  const waits = () => { const u = unit(), d = decisionOf(s, n); return !fs.existsSync(s.ended(n)) && !!u && (u.state === "shown" || u.state === "closed" && !!d && d.decision !== "dismissed"); };
  return pages.keep({
    hub, file: s.watch(n), argv: [__filename, "watch", hub, item, n, run], launch: launch && JSON.parse(launch), waitMs: WAIT_MS, mine: () => !!unit(), decided: () => false,
    shows: async url => { const r = await pn.ask(url, "/api/diff", "GET", MAX), u = unit(); return r && !!u && !!u.session && r.body.includes(u.session); },
    done: () => decisionOf(s, n),
    wake: run !== "-" && (async wanted => { if (waits()) await pn.wake(run, `${item}: code review decided`, `The developer decided in the page, or it closed. Run codereview.cjs read for ${item}, and write the decision into state.js before the reply. The hub's own script sent this, not a worker: it needs no reply.`, () => waits() && wanted()); }),
  });
}

// The decision of a unit recorded as closed whose page gave one since; a dismissal is what closed already says.
function late(s, u) {
  const d = u.state === "closed" && u.url && !fs.existsSync(s.ended(u.n)) ? decisionOf(s, u.n) : null;
  return !!d && d.decision !== "dismissed";
}

async function read(hub, item) {
  const s = await taken(hub, item), u = s.last;
  if (!u) return [`nothing: no change of ${item} was shown yet`];
  // A page this script took for closed (it could not see the process) may still have given a decision since.
  if (late(s, u)) settle(s, u);
  // Notes left in a tab that void could not end count too.
  if (u.state === "held" && !u.message) { const d = decisionOf(s, u.n); if (d && typeof d.message === "string" && d.message.trim()) { u.message = d.message.trim(); s.save(); } }
  // Held, and the worker changed it since: what the developer took back is gone, and nobody has seen the new change.
  if (u.state === "held") { try { if (!same(snapshot(s, u.worktree), u)) { u.state = "changed"; s.save(); } } catch { /* its worktree is gone */ } }
  if (u.state === "shown" && !u.url) settle(s, u); // start was ended before it wrote the page down, and the page is over
  if (u.state !== "shown" || !u.url) return said(u);
  const until = Date.now() + GRACE_MS;
  let open = true;
  while (!settle(s, u)) {
    if (!open || Date.now() >= until) {
      if (await unsure(s, u)) return [`pending: unit ${u.n}, its ${await unseen(s, u)}`];
      if (!open) { u.state = "closed"; s.save(); }
      break;
    }
    open = !!u.pid && !await pn.over(session(s, u)); // one that is ending says nothing any more, and its decision is on its way
    await pn.sleep(100);
  }
  return said(u);
}

async function approve(hub, item) {
  const s = await taken(hub, item), u = s.last;
  if (!u) refuse(`no change of ${item} was shown yet`);
  if (u.state === "shown") {
    if (await unsure(s, u)) refuse(`unit ${u.n}'s ${await unseen(s, u)}`);
    const ended = await endPage(s, u);
    const d = decisionOf(s, u.n);
    if (d && d.decision !== "dismissed") { settle(s, u); return said(u); }
    if (!ended) refuse(`unit ${u.n}'s page did not end when asked: ask the developer to close ${u.url}`);
  }
  // A page this script took for closed may have given a decision since: that one counts, as in read.
  if (late(s, u)) { settle(s, u); return said(u); }
  if (u.state === "annotated") refuse(`unit ${u.n} was annotated: its change is shown again first`);
  if (["shown", "closed", "held"].includes(u.state)) approveUnit(s, u, u.message || "");
  return said(u);
}

// Did the worker commit what the unit showed? After a rebase its tree is another, and its changed lines are the same.
function committed(u) {
  try {
    return commitsOf(u.worktree, u.head).some(c => c.tree === u.tree || (c.parents.length === 1 && hashOf(u.worktree, c.parent, c.sha) === u.hash));
  } catch { return false; }
}

// The developer's chat message beats Approve in the page (approvals.md): the last unit stops counting as approved, for read
// and for check, until approve records their yes or start shows the change again. Notes they left in the page stay.
async function setAside(hub, item) {
  const s = await taken(hub, item), u = s.last;
  if (!u) refuse(`no change of ${item} was shown yet`);
  if (u.state === "approved" && committed(u)) refuse(`unit ${u.n} is committed already, so there is nothing to take back: what they want changed is a change to the item`);
  const ended = u.state !== "shown" || (!await unsure(s, u) && await endPage(s, u));
  if (u.state === "shown" || late(s, u)) settle(s, u);
  if (u.state === "annotated") return said(u);
  u.state = "held";
  s.save();
  return [...said(u), ...(ended ? [] : [`its page did not end: ask the developer to close that tab, ${u.url}, since Approve in it does nothing now`])];
}

async function stop(hub, item) {
  let items = item ? [item] : [];
  if (!item) { try { items = fs.readdirSync(path.join(hub, "code-review")).filter(okItem).sort(); } catch { /* none was shown */ } }
  const out = [];
  for (const id of items) {
    const line = await locked(hub, id, async () => {
      const s = await taken(hub, id), u = s.last;
      if (!u || u.state !== "shown" || !u.url) return null;
      if (await unsure(s, u)) return `still open: ${id} unit ${u.n}'s ${await unseen(s, u)}`;
      if (!await isOpen(s, u)) return null;
      const ended = await endPage(s, u);
      const d = decisionOf(s, u.n);
      if (d && d.decision !== "dismissed") return `decided: ${id} unit ${u.n} has a decision; run read`;
      if (!ended) return `still open: ${id} unit ${u.n} did not end when asked: ask the developer to close ${u.url}`;
      u.state = "closed";
      s.save();
      return `stopped: ${id} unit ${u.n}`;
    });
    if (line) out.push(line);
  }
  return out.length ? out : ["nothing open: no code review page is open"];
}

// The branch's own commits, oldest first, each with its tree and its parents.
function commitsOf(wt, base, head = "HEAD") {
  if ([base, head].some(r => String(r).startsWith("-"))) cannot(`${base} or ${head} is not a ref`);
  try {
    const out = git(wt, ["log", "--reverse", "--no-show-signature", "--encoding=UTF-8", "--format=%H%x09%T%x09%P%x09%s", `${base}..${head}`]);
    return out.split("\n").filter(Boolean).map(l => { const [sha, tree, parents, ...subject] = l.split("\t"); const ps = parents.split(" ").filter(Boolean); return { sha, tree, parent: ps[0], parents: ps, subject: subject.join(" ") }; });
  } catch (e) { return cannot(e.message); }
}
const count = n => `${n} commit${n === 1 ? "" : "s"}`;

// The commits of the branch, and those among them that nobody approved.
function unapproved(s, wt, base, head = "HEAD") {
  const ok = s.data.units.filter(u => u.state === "approved");
  // An approved tree counts on the parent it was shown on. On another parent it is another change: a conflict resolved
  // to the branch's side has the approved tree, and drops what the base changed.
  const shown = new Set(ok.map(u => `${u.head} ${u.tree}`)), shas = new Set(s.data.accepted.map(b => b.sha));
  const hashes = new Set([...ok, ...s.data.accepted].map(x => x.hash).filter(Boolean));
  const commits = commitsOf(wt, base, head);
  sideObjects(s, wt); // the merge below is made again, which writes objects
  if (commits.some(c => c.parents.length === 2)) {
    const [major, minor] = (git(wt, ["version"]).match(/(\d+)\.(\d+)/) || []).slice(1).map(Number);
    if (!(major > 2 || (major === 2 && minor >= 38))) cannot(`the branch holds a merge commit, and git 2.38 or newer is needed to make that merge again (this is ${major}.${minor})`);
  }
  // A merge nobody wrote, such as GitHub's "Update branch": its tree is what git makes of its two parents by itself.
  const bare = path.join(s.dir, `merge.${process.pid}`);
  const plainMerge = c => c.parents.length === 2 && mergeAlone(wt, bare, c.parents[0], c.parents[1]) === c.tree;
  try {
    const bad = commits.filter(c => !shown.has(`${c.parent} ${c.tree}`) && !shas.has(c.sha) && !plainMerge(c) && !(c.parents.length === 1 && hashes.has(hashOf(wt, c.parent, c.sha))));
    return { commits, bad };
  } finally { fs.rmSync(bare, { recursive: true, force: true }); }
}

function check(hub, item, wtArg, base, head = "HEAD") {
  const wt = worktreeOf(wtArg), s = store(hub, item);
  const { commits, bad } = unapproved(s, wt, base, head);
  if (bad.length) process.exitCode = 1;
  return bad.length ? bad.map(c => `unapproved: ${c.sha} ${c.subject}`) : [`ok: ${count(commits.length)}, each approved`];
}

function accept(hub, item, wtArg, base) {
  const wt = worktreeOf(wtArg), s = store(hub, item);
  // The first time it takes the branch as it is. After that only what was committed since leave: a run with no leave
  // before it would accept commits nobody read.
  const first = !s.data.acceptedAt && !s.data.units.length && !s.data.left;
  if (!first && !s.data.left) refuse(`${item} already has a record and did not leave very-low since: accept takes only the commits made at another level`);
  // A commit that was there at leave is known by its name, or after a rebase by its changed lines: it is not taken here.
  const was = s.data.left || [], shas = new Set(was.map(x => x.sha)), hashes = new Set(was.map(x => x.hash).filter(Boolean));
  const commits = commitsOf(wt, base).map(c => ({ sha: c.sha, hash: c.parents.length === 1 ? hashOf(wt, c.parent, c.sha) : null }))
    .filter(c => !shas.has(c.sha) && !(c.hash && hashes.has(c.hash)));
  s.data.acceptedAt = new Date().toISOString();
  delete s.data.left;
  s.data.accepted = [...s.data.accepted, ...commits];
  s.save();
  return [`ok: ${count(commits.length)} accepted as ${commits.length === 1 ? "it is" : "they are"}`];
}

// The level stops being very-low: the head as it is now, so a later accept knows which commits came after.
function leave(hub, item, wtArg, base) {
  const wt = worktreeOf(wtArg), s = store(hub, item), head = git(wt, ["rev-parse", "HEAD"]);
  // The first mark stays: a second leave would hide the commits made at the other level since.
  if (!s.data.left) {
    // Every commit is approved when the level leaves very-low: one nobody read, amended later, would pass for a new one.
    const { commits, bad } = unapproved(s, wt, base);
    // remembered, so an accept after this is not taken for the first one
    if (bad.length) { s.data.acceptedAt = s.data.acceptedAt || new Date().toISOString(); s.save(); process.exitCode = 1; return bad.map(c => `unapproved: ${c.sha} ${c.subject}`); }
    s.data.left = commits.map(c => ({ sha: c.sha, hash: c.parents.length === 1 ? hashOf(wt, c.parent, c.sha) : null }));
    s.save();
  }
  return [`ok: ${item} left very-low at ${head}`];
}

const okItem = id => /^[A-Za-z0-9_-]+$/.test(String(id));
function options(args) {
  const opt = { chat: args.includes("--chat") };
  args = args.filter(a => a !== "--chat");
  for (let i = 0; i < args.length; i += 2) {
    if (!["--title", "--run"].includes(args[i]) || !args[i + 1]) refuse(USAGE);
    opt[args[i].slice(2)] = args[i + 1];
  }
  return opt;
}

async function main([cmd, hubArg, item, ...rest]) {
  if (cmd === "tool" && !hubArg) { const bin = pn.find(); return [bin ? `ok: ${bin}` : "missing: plannotator is not installed, neither on PATH nor in ~/.local/bin"]; }
  const arity = { start: n => n >= 1, read: n => n === 0, approve: n => n === 0, void: n => n === 0, stop: n => n === 0, check: n => n === 2 || n === 3, accept: n => n === 2, leave: n => n === 2 }[cmd];
  if (!arity || !hubArg || !arity(rest.length) || (cmd !== "stop" && !item) || (item && !okItem(item))) refuse(USAGE);
  const hub = path.resolve(hubArg);
  if (!fs.existsSync(hub)) refuse(`there is no folder ${hub}`);
  if (cmd === "check") return check(hub, item, ...rest); // it only reads
  if (cmd === "stop") return stop(hub, item); // it locks each item it ends
  const opt = cmd === "start" ? options(rest.slice(1)) : null;
  return locked(hub, item, () => (cmd === "start" ? start(hub, item, rest[0], opt) : { read, approve, void: setAside, accept, leave }[cmd](hub, item, ...rest)));
}

if (process.argv[2] === "watch") watch(process.argv.slice(3)).catch(e => { console.error(e.message); process.exit(1); });
else {
  process.stdout.on("error", () => process.exit(0));
  main(process.argv.slice(2)).then(
    lines => process.stdout.write(lines.join("\n") + "\n", () => process.exit()),
    e => process.stdout.write(`${e instanceof Stop ? e.message : `failed: ${e.message}`}\n`, () => process.exit(e instanceof Stop ? 2 : 1)),
  );
}
