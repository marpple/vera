#!/usr/bin/env node
"use strict";
// Keeps what became of each non-blocking finding of an item, for the hub's final report (review.md, "After the verdict", step 3). A finding
// that did not block is a follow-up, but a later round's change can settle it, and the next reviewer, who starts fresh, can name its place again.
//   node <this skill's folder>/scripts/findings.cjs note <hub folder> <item-id> --worktree <the item's worktree path>
//   node <this skill's folder>/scripts/findings.cjs set <hub folder> <item-id> <finding> left <line>
//   node <this skill's folder>/scripts/findings.cjs set <hub folder> <item-id> <finding> fixed "<what was done>"
//   node <this skill's folder>/scripts/findings.cjs set <hub folder> <item-id> <finding> same <a finding that stays>
// It writes <hub>/reviews/<item-id>.findings.json, and no other file: { item, head, rounds, unread, findings: [{ id, round, kind, file, line, to,
//   what, why, suggests, outcome, by, now, how, of }] }. An id is r<round>.<i>, i counting the non-blocking findings of the saved verdict from 1.
//   line and to are the reviewer's; now is where the finding stands at `head` ({ line, to }), or null when nobody said.
//   outcome: "left" (nobody fixed it: a follow-up) | "fixed" (how says what was done) | "same" (of names the finding that stands for it)
//            | "look" (how says why the hub has to look; until it did, the report says that nobody checked it)
//   by: "hub" for what the hub said, "script" for what the diff shows.
// note reads every saved verdict of the item, <hub>/reviews/<item-id>-r<n>.md, and of its walkthroughs the head each round read and the `fix` of
//   each finding. It decides only what it can see:
//   - A `fix` in the walkthrough says how the hub had it handled: "fixed".
//   - No line within NEAR lines of the finding changed from its round's head to HEAD of the worktree: "left", with the lines it has now.
//   - Anything else is "look": a line there changed, the file is gone, a later round names the same place, or git cannot compare.
//   A change elsewhere can settle a finding too: `set` takes a "left" as well, when the hub knows.
//   What the hub said stays. Only its "left" is compared again, from the head it was said at, and with the rounds after it.
// Exit 0: "ok: <n> non-blocking findings: <a> left, <b> fixed, <c> the same as another, <d> to look at", then a line for each to look at:
//   "look: <id> <file>:<line> — <first 60 characters of what is wrong> (<why>)", and for a round that cannot be read as findings
//   "unread: round <n>: <why>". set prints "ok: <id> <outcome>; <d> to look at".
// Exit 2: "cannot record: <reason>"; no file changed.
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { FINDING } = require("./verdict.cjs");

// A fix often stands beside the line a reviewer named (a check before it), so a change this near is one the hub looks at.
const NEAR = 3;

const cannot = why => { console.log(`cannot record: ${why}`); process.exit(2); };

// Where the lines from..to stand after a diff without context lines, or null when it changed one of them or one NEAR them.
function moved(diff, from, to) {
  let shift = 0;
  for (const m of diff.matchAll(/^@@ -(\d+)(?:,(\d+))? \+\d+(?:,(\d+))? @@/gm)) {
    const at = Number(m[1]), cut = m[2] === undefined ? 1 : Number(m[2]), put = m[3] === undefined ? 1 : Number(m[3]);
    const first = cut ? at : at + 1, last = cut ? at + cut - 1 : at; // with nothing cut, the new lines stand between `at` and the next
    if (last < from - NEAR) shift += put - cut;
    else if (first <= to + NEAR) return null;
  }
  return { line: from + shift, to: to + shift };
}

// The saved verdicts of the item, by round: { round, findings } with the non-blocking ones, or { round, unread }.
function savedRounds(reviews, item) {
  const rounds = [];
  for (const name of fs.readdirSync(reviews)) {
    const n = name.startsWith(`${item}-r`) && /^([1-9]\d*)\.md$/.exec(name.slice(item.length + 2));
    if (!n) continue;
    const round = Number(n[1]);
    let text;
    try { text = fs.readFileSync(path.join(reviews, name), "utf8"); }
    catch (e) { rounds.push({ round, unread: `${name} cannot be read (${e.code || e.message})` }); continue; }
    const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/).map(l => l.trim()).filter(Boolean), found = lines.slice(1).map(l => FINDING.exec(l));
    if (!/^VERDICT: (PASS|CHANGES)$/.test(lines[0] || "") || found.includes(null)) { rounds.push({ round, unread: `${name} is not in the verdict form` }); continue; }
    const findings = found.map((m, i) => ({ m, kind: (/^\[non-blocking:([\w-]+)\]/.exec(lines[i + 1]) || [])[1] || "" })).filter(f => f.m[1] === "non-blocking")
      .map(({ m, kind }, i) => ({ id: `r${round}.${i + 1}`, round, kind, file: m[2], line: Number(m[3]), to: Number(m[4] || m[3]), what: m[5], why: m[6] || "", suggests: m[7] }));
    rounds.push({ round, findings });
  }
  return rounds.sort((a, b) => a.round - b.round);
}

// What the item's walkthroughs say of a round, the newest file that holds it: { head, findings }.
function walkRounds(hub, item) {
  const dir = path.join(hub, "walkthroughs"), byRound = new Map();
  let names = [];
  try { names = fs.readdirSync(dir); } catch { return byRound; }
  const files = names.map(name => [name, name.startsWith(`${item}-w`) && /^([1-9]\d*)\.js$/.exec(name.slice(item.length + 2))]).filter(([, n]) => n);
  for (const [name] of files.sort((a, b) => b[1][1] - a[1][1])) {
    let review;
    try { review = JSON.parse(/^\s*window\.HUB_WALK\s*=\s*([\s\S]*?);?\s*$/.exec(fs.readFileSync(path.join(dir, name), "utf8"))[1]).review; } catch { continue; }
    for (const r of Array.isArray(review) ? review : []) if (r && typeof r.round === "number" && !byRound.has(r.round)) byRound.set(r.round, r);
  }
  return byRound;
}

// The `fix` the walkthrough gives a finding. The page's sentences can be in another language than the verdict's, so a finding is known by
// its place, and among several of one place by its turn.
function handled(walk, findings, f) {
  const at = x => x && x.level === "non-blocking" && x.file === f.file && x.line === f.line;
  const turn = findings.filter(x => x.file === f.file && x.line === f.line).indexOf(f);
  const shown = (walk && Array.isArray(walk.findings) ? walk.findings : []).filter(at)[turn];
  return shown && typeof shown.fix === "string" ? shown.fix.trim() : "";
}

const recordFile = (hub, item) => path.join(hub, "reviews", `${item}.findings.json`);
function readRecord(hub, item) {
  const file = recordFile(hub, item);
  let text;
  try { text = fs.readFileSync(file, "utf8"); }
  catch (e) { return e.code === "ENOENT" ? null : cannot(`${file} cannot be read (${e.code || e.message})`); }
  let r;
  try { r = JSON.parse(text); } catch { r = null; }
  return r && Array.isArray(r.findings) ? r : cannot(`${file} is not a record of this script; move it aside to write a new one`);
}
function write(hub, item, record) {
  const file = recordFile(hub, item), tmp = `${file}.${process.pid}.tmp`;
  try { fs.writeFileSync(tmp, JSON.stringify(record, null, 1) + "\n"); fs.renameSync(tmp, file); }
  catch (e) { fs.rmSync(tmp, { force: true }); cannot(`${file} cannot be written (${e.code || e.message})`); }
}

const count = (record, outcome) => record.findings.filter(f => f.outcome === outcome).length;

function note(hub, item, worktree) {
  const git = (...args) => {
    try { return execFileSync("git", ["-C", worktree, "--literal-pathspecs", ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], maxBuffer: 256 * 1024 * 1024, env: { ...process.env, GIT_DIFF_OPTS: "" } }); }
    catch { return null; }
  };
  const [top, head] = (git("rev-parse", "--show-toplevel", "HEAD^{commit}") || "").split("\n");
  if (!top || !head) cannot(`${worktree} is not a worktree with a commit`);
  const rounds = savedRounds(path.join(hub, "reviews"), item);
  if (!rounds.length) cannot(`${path.join(hub, "reviews")} holds no verdict of ${item}`);
  const walks = walkRounds(hub, item), before = readRecord(hub, item);
  const kept = new Map(), once = (key, make) => { if (!kept.has(key)) kept.set(key, make()); return kept.get(key); };
  const holds = (at, file) => once(`holds ${at} ${file}`, () => git("cat-file", "-e", `${at}:${file}`) !== null);
  const diffOf = (old, file) => once(`diff ${old} ${file}`, () => git("diff", "--no-ext-diff", "--no-color", "--no-textconv", "--no-renames", "--text", "--diff-algorithm=myers", "--no-relative", "--inter-hunk-context=0", "--unified=0", old, head, "--", file));
  const commit = h => once(`commit ${h}`, () => (git("rev-parse", "--verify", `${h}^{commit}`) || "").trim());
  // The reviewer may name a file by its full path, as its brief names the worktree.
  const real = p => { try { return fs.realpathSync(p); } catch { return p; } };
  const inRepo = file => {
    if (!path.isAbsolute(file)) return path.posix.normalize(file);
    for (const root of new Set([worktree, top, real(top)])) if (file.startsWith(root + path.sep)) return path.posix.normalize(path.relative(root, file));
    return file;
  };
  const since = (from, file, at, said) => {
    const old = from && commit(from);
    if (!from) return { why: `the walkthrough does not say which head round ${said} read` };
    if (!old) return { why: `git has no commit ${from} any more` };
    if (old === head) return { now: at };
    const none = { why: "it names no file of the repository" };
    if (path.isAbsolute(file)) return none;
    const diff = diffOf(old, file), kind = diff === null ? "" : (/^(new|deleted) file mode /m.exec(diff.split("\n@@ ", 1)[0]) || [])[1];
    if (diff === null) return { why: "git cannot compare its file" };
    if (kind === "deleted") return { why: "its file is gone" };
    if (kind === "new" || !diff && !holds(old, file)) return none;
    const now = moved(diff, at.line, at.to);
    return now ? { now } : { why: `the code there changed since round ${said}` };
  };

  const findings = [];
  for (const { round, findings: found } of rounds) for (const f of found || []) {
    const walk = walks.get(round), fix = handled(walk, found, f), was = before && before.findings.find(b => b.id === f.id && b.file === f.file && b.line === f.line && b.what === f.what);
    const said = was && was.by === "hub" && was.outcome === "left" ? was : null; // the hub's own "left"
    const { now = null, why } = said ? since(said.at, inRepo(f.file), said.now, said.upTo) : since(walk && walk.head, inRepo(f.file), { line: f.line, to: f.to }, round);
    if (was && was.by === "hub" && !said && !fix) { findings.push({ ...was, now }); continue; }
    findings.push({ ...f, ...(fix ? { outcome: "fixed", by: "hub", now, how: fix } : now ? { outcome: "left", by: said ? "hub" : "script", now, how: "" } : { outcome: "look", by: "script", now: null, how: why }),
      ...(said && now && !fix ? { at: said.at, upTo: said.upTo } : {}) });
  }
  // A later round that names the place of a finding nobody settled: the same thing said again, or another one. Only a reader can tell.
  const near = (a, b) => a.now && b.now && inRepo(a.file) === inRepo(b.file) && a.now.line <= b.now.to + NEAR && b.now.line <= a.now.to + NEAR;
  for (const f of findings.filter(x => x.outcome === "left")) {
    const again = findings.find(x => x.round > Math.max(f.round, f.upTo || 0) && x.outcome !== "same" && near(f, x));
    if (again) Object.assign(f, { outcome: "look", by: "script", how: `${again.id} names the same place` });
  }
  // The hub's "left" is compared from where it was said; its line there moves with this head.
  for (const f of findings) if (f.outcome === "left" && f.by === "hub") f.at = head; else if (f.outcome !== "left") { delete f.at; delete f.upTo; }
  const unread = rounds.filter(r => r.unread).map(r => ({ round: r.round, why: r.unread }));
  const record = { item, head, rounds: rounds[rounds.length - 1].round, unread, findings };
  write(hub, item, record);
  const shown = f => { const c = Array.from(f.what); return `look: ${f.id} ${f.file}:${f.line} — ${c.slice(0, 60).join("")}${c.length > 60 ? "…" : ""} (${f.how})`; };
  console.log([`ok: ${findings.length} non-blocking finding${findings.length === 1 ? "" : "s"}: ${count(record, "left")} left, ${count(record, "fixed")} fixed, ${count(record, "same")} the same as another, ${count(record, "look")} to look at`,
    ...findings.filter(f => f.outcome === "look").map(shown), ...unread.map(u => `unread: round ${u.round}: ${u.why}`)].join("\n"));
}

function set(hub, item, id, outcome, value) {
  const record = readRecord(hub, item) || cannot(`${recordFile(hub, item)} does not exist; run note first`);
  const f = record.findings.find(x => x.id === id) || cannot(`${item} has no finding ${id}`);
  if (outcome === "left") {
    if (!/^[1-9]\d*$/.test(value)) cannot("left needs the line the finding stands on now");
    const line = Number(value);
    Object.assign(f, { outcome, by: "hub", now: { line, to: line + f.to - f.line }, how: "", at: record.head, upTo: record.rounds });
    delete f.of;
  } else {
    if (outcome === "fixed" && (!value.trim() || /[\r\n]/.test(value))) cannot("fixed needs one line that says what was done");
    if (outcome === "same") {
      const other = record.findings.find(x => x.id === value) || cannot(`${item} has no finding ${value}`);
      if (other === f) cannot(`${id} cannot stand for itself`);
      if (other.outcome === "same") cannot(`${value} is the same as ${other.of}: name that one`);
      for (const x of record.findings) if (x.outcome === "same" && x.of === id) x.of = value;
    }
    Object.assign(f, { outcome, by: "hub", how: outcome === "fixed" ? value.trim() : "" });
    delete f.of; delete f.at; delete f.upTo;
    if (outcome === "same") f.of = value;
  }
  write(hub, item, record);
  console.log(`ok: ${id} ${outcome}; ${count(record, "look")} to look at`);
}

function main() {
  const [command, hub, item, ...rest] = process.argv.slice(2);
  const usage = () => cannot("usage: findings.cjs note <hub folder> <item-id> --worktree <path> | set <hub folder> <item-id> <finding> left <line> | fixed \"<what was done>\" | same <finding>");
  if (!hub || !/^[A-Za-z0-9_-]+$/.test(item || "")) usage();
  if (!fs.existsSync(path.join(hub, "reviews"))) cannot(`${hub} holds no reviews folder`);
  if (command === "note" && rest.length === 2 && rest[0] === "--worktree") note(hub, item, path.resolve(rest[1]));
  else if (command === "set" && rest.length === 3 && ["left", "fixed", "same"].includes(rest[1])) set(hub, item, rest[0], rest[1], rest[2]);
  else usage();
}

// report.cjs reads the saved verdicts of an item that has no record.
module.exports = { savedRounds };
if (require.main === module) main();
