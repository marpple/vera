#!/usr/bin/env node
"use strict";
// Counts the review rounds hub folders recorded, so a change to the review rules can be compared with the runs before it.
//
//   node tools/review-stats.cjs [--json] <folder>...
//
// <folder> is a hub folder (it holds reviews/), a folder of hub folders such as a repo's _hub, or both at once; a hub
// folder named twice is read once. Only the saved verdicts are read, reviews/<id>-r<n>.md, in the form
// skills/hub/references/reviewer.md gives: "VERDICT: PASS" or "VERDICT: CHANGES", then one "[blocking] " or
// "[non-blocking] " line per finding. A finding needs no more than its tag here: one whose place is not written as
// "<file>:<line> — " counts as a finding in the code. An item is left out of every count and named under "not counted"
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
const fs = require("node:fs");
const path = require("node:path");

const FINDING = /^\[(blocking|non-blocking)\] (?:(\S(?:(?! [—–] ).)*?):\d+(?:-\d+)? [—–] )?/;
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
  gaps.sort((a, b) => a - b);
  if (gaps.length) c.minutesBetween = Math.round(gaps.length % 2 ? gaps[(gaps.length - 1) / 2] : (gaps[gaps.length / 2 - 1] + gaps[gaps.length / 2]) / 2);
  return c;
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
  const json = argv.includes("--json");
  const folders = argv.filter((a) => a !== "--json");
  if (!folders.length) { console.error("usage: node tools/review-stats.cjs [--json] <hub folder, or a folder of hub folders>..."); return 2; }
  const hubs = [], read = new Set();
  for (const folder of folders) {
    const found = hubsIn(folder);
    if (!found.length) { console.error(`review-stats: ${folder} holds no hub folder (a folder with reviews/ in it)`); return 2; }
    for (const dir of found) {
      const real = fs.realpathSync(dir);
      if (read.has(real)) continue;
      read.add(real);
      const hub = readHub(dir);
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
module.exports = { parse, readHub, count };
