#!/usr/bin/env node
"use strict";
// Counts the review rounds hub folders recorded, so a change to the review rules can be compared with the runs before it.
//
//   node tools/review-stats.cjs [--json] [--repo <clone> [--base <ref>]] <folder>...
//
// <folder> is a hub folder (it holds reviews/), a folder of hub folders such as a repo's _hub, or both at once; a hub
// folder named twice is read once. Only the saved verdicts are read, reviews/<id>-r<n>.md, in the form
// skills/hub/references/reviewer.md gives: "VERDICT: PASS" or "VERDICT: CHANGES", then one "[blocking] " or
// "[non-blocking] " line per finding, with or without the kind a tag may name ("[non-blocking:structure] "). A finding
// needs no more than its tag here: one whose place is not written as "<file>:<line> — " counts as a finding in the code.
// An item is left out of every count and named under "not counted"
// when one of its verdicts is outside that form (older hubs saved them as the reviewer worded them) or when its saved
// rounds do not run 1, 2, 3 and so on, since round 1 and the round before a round are then unknown.
// For each hub folder, and for all of them when there are several, it prints:
// - the items, the rounds, the rounds per item, and how many items took one, two, and three or more rounds;
// - how many items passed round 1;
// - the rounds after a PASS: the saved verdict of the round before it says PASS, so a change made after that review
//   opened it. A CHANGES the hub settled itself (review.md, "After the verdict", steps 4 and 7) stays a CHANGES here;
// - the rounds the page alone blocked: a CHANGES whose every blocking finding names a walkthrough file,
//   walkthroughs/<id>-w<n>.js. Step 7 settles such a round with no other round while the head stays, and "then another
//   round" counts each one that another round followed, whatever opened it;
// - the blocking findings in the code per round 1 and per later round, and the blocking findings about the page;
// - the non-blocking findings per item;
// - the median minutes between two verdicts of one item, by the files' times: the fix and its review, and after a PASS
//   whatever came before the change. A gap under a minute is not counted, so a copied folder, which lost the times,
//   prints no line.
// --json prints the same numbers and each item's rounds. Exit 2: no folder, or a folder that holds no hub folder.
//
// The saved verdicts do not say what opened a round. --repo <clone> asks git in the repo's clone, and only reads there.
// The head each round reviewed comes from the `review` list of the item's walkthrough files, walkthroughs/<id>-w<n>.js,
// which `verdict.cjs record --head` fills. For every round after the first, the tool then says:
// - what moved the head: nothing (the same head), new commits (the earlier head is an ancestor of this one), or a rebase;
// - how many added and removed lines of the item's own patch differ between the two heads, beside the lines of the patch.
//   The lines are compared without their file's name, so a rebase git applied without a conflict differs by 0, and so does
//   a file that only moved to another name. The item's own patch is the diff from the commit a head sits on: the merge
//   base with --base (by default origin/HEAD, then origin/main, origin/master, main, master), and for a head a merge
//   commit brought into the base, where it left the base's own line. For an item on a parent's branch that is the
//   parent's lines too, so a nearer commit goes first: a head a round of another item reviewed, or the `baseSha` of the
//   walkthrough file written at this head. A parent's commit that neither names still counts as the item's own.
// It prints one line for the rounds after a PASS and one for those after a CHANGES, with the number of rounds the two
// medians are of. A round whose head no walkthrough records, or whose commit the clone does not hold, is "unknown", and
// a round whose patch has no known start (a base moved up to its head) is out of the medians. Exit 2 as well: --repo
// with no clone, or no base in it.
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const FINDING = /^\[(blocking|non-blocking)(?::[\w-]+)?\] (?:(\S(?:(?! [—–] ).)*?):\d+(?:-\d+)? [—–] )?/;
const PAGE = /(^|\/)walkthroughs\/[^/]+-w\d+\.js$/;

// One saved verdict: { verdict, code, page, nonBlocking }, or null when the text is not in the reviewer's form.
function parse(text) {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const verdict = /^VERDICT: (PASS|CHANGES)$/.exec(lines[0] || "");
  if (!verdict) return null;
  const round = { verdict: verdict[1], code: 0, page: 0, nonBlocking: 0 };
  for (const line of lines.slice(1)) {
    const m = FINDING.exec(line);
    if (!m) return null;
    if (m[1] === "non-blocking") round.nonBlocking++;
    else if (m[2] && PAGE.test(m[2])) round.page++;
    else round.code++;
  }
  // verdict.cjs refuses these two as well: the verdict and its findings disagree.
  if ((round.verdict === "PASS") !== (round.code + round.page === 0)) return null;
  return round;
}

// A hub folder's items, each with its rounds in order, and the ids left out.
function readHub(dir) {
  const items = new Map(), skipped = new Set();
  let names = [];
  try { names = fs.readdirSync(path.join(dir, "reviews")); } catch {}
  for (const name of names.sort()) {
    const m = /^(.+)-r(\d+)\.md$/.exec(name);
    if (!m) continue;
    const file = path.join(dir, "reviews", name);
    let round, at;
    // An entry that is no file, or one a live hub moved aside meanwhile, is no saved verdict.
    try { round = parse(fs.readFileSync(file, "utf8")); at = fs.statSync(file).mtimeMs; } catch { continue; }
    if (!items.has(m[1])) items.set(m[1], []);
    if (round) items.get(m[1]).push({ n: Number(m[2]), at, ...round });
    else skipped.add(m[1]);
  }
  for (const [id, rounds] of items) {
    rounds.sort((a, b) => a.n - b.n);
    if (rounds.some((r, i) => r.n !== i + 1)) skipped.add(id);
  }
  for (const id of skipped) items.delete(id);
  return { items: [...items].map(([id, rounds]) => ({ id, rounds })), notCounted: [...skipped].sort() };
}

function count(items) {
  const c = { items: items.length, rounds: 0, oneRound: 0, twoRounds: 0, threeOrMore: 0, firstPassed: 0, afterPass: 0, pageAlone: 0, pageAloneThenRound: 0,
    blockingCodeFirst: 0, laterRounds: 0, blockingCodeLater: 0, blockingPage: 0, nonBlocking: 0, minutesBetween: null };
  const gaps = [];
  for (const { rounds } of items) {
    c.rounds += rounds.length;
    c[rounds.length === 1 ? "oneRound" : rounds.length === 2 ? "twoRounds" : "threeOrMore"]++;
    rounds.forEach((r, i) => {
      const before = rounds[i - 1];
      if (!before) { c.blockingCodeFirst += r.code; if (r.verdict === "PASS") c.firstPassed++; }
      else {
        c.laterRounds++;
        c.blockingCodeLater += r.code;
        if (before.verdict === "PASS") c.afterPass++;
        if (r.at - before.at >= 60000) gaps.push((r.at - before.at) / 60000);
      }
      c.blockingPage += r.page;
      c.nonBlocking += r.nonBlocking;
      if (r.verdict === "CHANGES" && !r.code) { c.pageAlone++; if (rounds[i + 1]) c.pageAloneThenRound++; }
    });
  }
  c.minutesBetween = median(gaps);
  // Only with --repo, which gives each later round a `moved`: without it the counts are what they were.
  if (items.some(({ rounds }) => rounds.some((r) => "moved" in r))) c.moves = { afterPass: moves(items, "PASS"), afterChanges: moves(items, "CHANGES") };
  return c;
}

const median = (numbers) => {
  const n = [...numbers].sort((a, b) => a - b);
  return n.length ? Math.round(n.length % 2 ? n[(n.length - 1) / 2] : (n[n.length / 2 - 1] + n[n.length / 2]) / 2) : null;
};

// What moved the head before the rounds that follow a round with this verdict, and how far the item's own patch moved.
function moves(items, verdict) {
  const m = { rounds: 0, rebase: 0, commits: 0, same: 0, unknown: 0, measured: 0, differs: null, patch: null };
  const differs = [], patch = [];
  for (const { rounds } of items) rounds.forEach((r, i) => {
    if (!i || rounds[i - 1].verdict !== verdict) return;
    m.rounds++;
    m[r.moved || "unknown"]++;
    if (r.moved && r.differs !== null) { differs.push(r.differs); patch.push(r.patch); }
  });
  m.measured = differs.length;
  m.differs = median(differs);
  m.patch = median(patch);
  return m;
}

// git in the clone: what it printed, or null when it failed; `status` is its exit code alone. No command here writes.
function gitIn(repo) {
  const run = (args) => spawnSync("git", ["-c", "core.quotePath=false", "-C", repo, ...args], { encoding: "utf8", maxBuffer: 1 << 28 });
  const git = (...args) => { const r = run(args); return r.status === 0 ? r.stdout : null; };
  git.status = (...args) => run(args).status;
  const known = new Map();
  // A hub folder is data: only what looks like a commit's name reaches git, so a `head` cannot be read as an option.
  git.commit = (name) => {
    if (typeof name !== "string" || !/^[0-9a-f]{7,40}$/i.test(name)) return null;
    if (!known.has(name)) known.set(name, (git("rev-parse", "--verify", "--quiet", `${name}^{commit}`) || "").trim() || null);
    return known.get(name);
  };
  return git;
}

const WALK = /^\s*window\.HUB_WALK\s*=\s*([\s\S]*?);?\s*$/;

// What a hub folder's walkthrough files record: for each item the head of each review round (a later file repeats the
// earlier rounds, and its word is the last), and for each file the head it was written at with the base it names.
function readHeads(dir) {
  const heads = new Map(), bases = [];
  let names = [];
  try { names = fs.readdirSync(path.join(dir, "walkthroughs")); } catch {}
  const files = names.map((name) => /^(.+)-w(\d+)\.js$/.exec(name)).filter(Boolean).sort((a, b) => a[2] - b[2]);
  for (const [name, id] of files) {
    let w;
    try { w = JSON.parse(WALK.exec(fs.readFileSync(path.join(dir, "walkthroughs", name), "utf8"))[1]); } catch { continue; }
    if (!w || typeof w !== "object") continue;
    bases.push([w.head, w.baseSha]);
    if (!heads.has(id)) heads.set(id, new Map());
    for (const r of Array.isArray(w.review) ? w.review : []) if (r && r.head) heads.get(id).set(String(r.round), r.head);
  }
  return { heads, bases };
}

// The added and removed lines of a diff, each with its sign and without its file: the headers before a hunk are left out.
function patchLines(diff) {
  const lines = [];
  let hunk = false;
  for (const line of diff.split("\n")) {
    if (line.startsWith("diff --git ")) hunk = false;
    else if (line.startsWith("@@")) hunk = true;
    else if (hunk && (line[0] === "+" || line[0] === "-")) lines.push(line);
  }
  return lines;
}

// How many lines are in one of the two patches and not in the other, a line that is there twice counting twice.
function differing(a, b) {
  const left = new Map();
  for (const line of a) left.set(line, (left.get(line) || 0) + 1);
  let both = 0;
  for (const line of b) { const n = left.get(line) || 0; if (n) { both++; left.set(line, n - 1); } }
  return a.length + b.length - 2 * both;
}

// Gives every round its `head`, and every later round `moved`, `differs` and `patch` (null: unknown), from git.
function explain(items, dir, git, base) {
  const { heads, bases } = readHeads(dir);
  const reviewedFor = new Map(), patches = new Map();
  // Every head a walkthrough records marks its item, counted or not: a parent left out of the counts is a parent still.
  for (const [id, rounds] of heads) for (const name of rounds.values()) {
    const head = git.commit(name);
    if (head) reviewedFor.set(head, (reviewedFor.get(head) || new Set()).add(id));
  }
  for (const { id, rounds } of items) for (const r of rounds) r.head = git.commit(heads.has(id) ? heads.get(id).get(String(r.n)) : undefined);
  const under = (a, b) => git.status("merge-base", "--is-ancestor", a, b) === 0;
  const one = (...args) => (git(...args) || "").trim() || null;
  // The commit an item's head sits on: the merge base, or nearer the head, a parent item's reviewed head or the base the
  // walkthrough written at this head names. The item's own earlier heads are its own lines, and never what it sits on.
  const sitsOn = (id, head) => {
    let on = one("merge-base", head, base);
    if (on === head) {
      // The base holds the head already. A merge commit brought it in: the oldest commit of the base's own line that the
      // head does not reach has, as its first parent, the commit where the item left that line. A base moved up to the
      // head itself leaves nothing to tell the item's lines by.
      const last = (git("rev-list", "--first-parent", base, `^${head}`) || "").trim().split("\n").pop();
      on = last ? one("rev-parse", "--verify", "--quiet", `${last}^`) : null;
      if (on === head) on = null;
    }
    // A parent's head counts only above that commit: one the head reaches some other way was squashed into the base.
    // In the order of the history and not of the commits' dates, so the nearest of a parent's heads comes first.
    const below = on ? (git("rev-list", "--topo-order", head, `^${on}`) || "").split("\n").slice(1) : [];
    on = below.find((sha) => reviewedFor.has(sha) && !reviewedFor.get(sha).has(id) && under(on, sha)) || on;
    for (const [walkHead, walkBase] of bases) {
      const named = git.commit(walkHead) === head && git.commit(walkBase);
      if (named && named !== head && under(named, head) && (!on || under(on, named))) on = named;
    }
    return on;
  };
  const patchOf = (id, head) => {
    if (!patches.has(`${id} ${head}`)) {
      const on = sitsOn(id, head);
      const diff = on && git("diff", "--no-ext-diff", "--no-textconv", "--no-color", "--no-renames", "-U0", on, head);
      patches.set(`${id} ${head}`, typeof diff === "string" ? patchLines(diff) : null);
    }
    return patches.get(`${id} ${head}`);
  };
  for (const { id, rounds } of items) rounds.forEach((r, i) => {
    if (!i) return;
    const before = rounds[i - 1].head;
    Object.assign(r, { moved: null, differs: null, patch: null });
    if (!r.head || !before) return;
    const ancestor = r.head === before ? 0 : git.status("merge-base", "--is-ancestor", before, r.head);
    r.moved = r.head === before ? "same" : ancestor === 0 ? "commits" : ancestor === 1 ? "rebase" : null;
    const was = patchOf(id, before), is = patchOf(id, r.head);
    if (r.moved && was && is) { r.differs = differing(was, is); r.patch = is.length; }
  });
}

const per = (n, of) => (of ? (n / of).toFixed(2) : "0.00");

function show(title, c, notCounted) {
  const out = [title,
    `  items ${c.items}, rounds ${c.rounds}, ${per(c.rounds, c.items)} per item (1 round: ${c.oneRound}, 2 rounds: ${c.twoRounds}, 3 or more: ${c.threeOrMore})`,
    `  round 1 passed: ${c.firstPassed} of ${c.items}`,
    `  rounds after a PASS: ${c.afterPass} of ${c.rounds}`,
    `  rounds the page alone blocked: ${c.pageAlone}, then another round: ${c.pageAloneThenRound}`,
    `  blocking findings in the code: ${per(c.blockingCodeFirst, c.items)} per round 1, ${per(c.blockingCodeLater, c.laterRounds)} per later round; about the page: ${c.blockingPage}`,
    `  non-blocking findings: ${c.nonBlocking}, ${per(c.nonBlocking, c.items)} per item`];
  if (c.minutesBetween !== null) out.push(`  between two verdicts: a median of ${c.minutesBetween} min, by the files' times`);
  for (const [name, m] of c.moves ? [["a PASS", c.moves.afterPass], ["a CHANGES", c.moves.afterChanges]] : []) {
    out.push(`  before the ${m.rounds} round${m.rounds === 1 ? "" : "s"} after ${name}: a rebase ${m.rebase}, new commits ${m.commits}, the same head ${m.same}, unknown ${m.unknown}`
      + (m.measured ? `; lines of the item's own patch that differ: a median of ${m.differs}, of a median of ${m.patch} in the patch, over ${m.measured} round${m.measured === 1 ? "" : "s"}` : ""));
  }
  if (notCounted) out.push(`  not counted${notCounted}`);
  return out.join("\n");
}

const isHub = (dir) => { try { return fs.statSync(path.join(dir, "reviews")).isDirectory(); } catch { return false; } };

// The hub folders an argument names: itself and the folders in it, each when it holds reviews/.
function hubsIn(dir) {
  let names = [];
  try { names = fs.readdirSync(dir).sort(); } catch {}
  return [dir, ...names.map((name) => path.join(dir, name))].filter(isHub);
}

function main(argv) {
  const usage = () => { console.error("usage: node tools/review-stats.cjs [--json] [--repo <clone> [--base <ref>]] <hub folder, or a folder of hub folders>..."); return 2; };
  const folders = [], given = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--json") given.json = true;
    else if (argv[i] === "--repo" || argv[i] === "--base") { if (!argv[i + 1] || argv[i + 1].startsWith("--")) return usage(); given[argv[i].slice(2)] = argv[++i]; }
    else folders.push(argv[i]);
  }
  const json = !!given.json;
  if (!folders.length || (given.base && !given.repo)) return usage();
  let git = null, base = null;
  if (given.repo) {
    git = gitIn(given.repo);
    if (git("rev-parse", "--git-dir") === null) { console.error(`review-stats: ${given.repo} is no git repo`); return 2; }
    base = (given.base ? [given.base] : ["origin/HEAD", "origin/main", "origin/master", "main", "master"])
      .map((ref) => (git("rev-parse", "--verify", "--quiet", "--end-of-options", `${ref}^{commit}`) || "").trim()).find(Boolean);
    if (!base) { console.error(`review-stats: ${given.base ? `${given.base} is no commit in ${given.repo}` : `${given.repo} has no origin/HEAD, main or master: name the base branch with --base`}`); return 2; }
  }
  const hubs = [], read = new Set();
  for (const folder of folders) {
    const found = hubsIn(folder);
    if (!found.length) { console.error(`review-stats: ${folder} holds no hub folder (a folder with reviews/ in it)`); return 2; }
    for (const dir of found) {
      const real = fs.realpathSync(dir);
      if (read.has(real)) continue;
      read.add(real);
      const hub = readHub(dir);
      if (git) explain(hub.items, dir, git, base);
      hubs.push({ folder: dir, counts: count(hub.items), ...hub });
    }
  }
  const all = count(hubs.flatMap((h) => h.items));
  const notCounted = hubs.reduce((n, h) => n + h.notCounted.length, 0);
  if (json) { console.log(JSON.stringify({ hubs, all, notCounted }, null, 1)); return 0; }
  const parts = hubs.map((h) => show(h.folder, h.counts, h.notCounted.length ? `, a verdict outside the form or a round missing: ${h.notCounted.join(", ")}` : ""));
  if (hubs.length > 1) parts.push(show(`all ${hubs.length} hub folders`, all, notCounted ? `: ${notCounted} item${notCounted === 1 ? "" : "s"}, named above` : ""));
  console.log(parts.join("\n\n"));
  return 0;
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));
module.exports = { parse, readHub, count, patchLines, differing };
