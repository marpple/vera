#!/usr/bin/env node
"use strict";
// Reads a reviewer's saved answer (a VERDICT: line, then one line per finding) so the hub reads no more of the findings than it must judge.
//   node <this skill's folder>/scripts/verdict.cjs check  <verdict file>
//   node <this skill's folder>/scripts/verdict.cjs record <verdict file> <walkthrough file> --round <n> --head <sha> [--from <earlier walkthrough file>]
//   node <this skill's folder>/scripts/verdict.cjs reply  <verdict file> [--except <i>[,<i>...]]
//   node <this skill's folder>/scripts/verdict.cjs comment <verdict file> --worktree <the item's worktree path> [--blocking <label>] [--non-blocking <label>] [--page <label>]
// check, record exit 0: "ok: <PASS|CHANGES>, <b> blocking, <n> non-blocking", then one line per blocking finding with its place and its first words:
//   "<i>. <file>:<line> — <first 60 characters of what is wrong>" and "…" after them when what is wrong is longer ("<file>:<from>-<to>"
//   for a range; i counts from 1, blocking findings only, in the file's order; characters are code points). The rest of a finding is
//   not printed again: it stays in the verdict file, which the reviewer wrote (or the hub saved, when the reviewer could not write it) and the hub reads only for the blocking lines it must judge.
// record adds "; rounds <list>" to that first line: the numeric `round` values the walkthrough's review holds afterwards, in its order.
// reply exit 0: "REVIEW:", then each blocking finding in full, "<i>. <file>:<line> — <the parts as written>", with the same numbers
//   check and record gave, minus those named in --except.
// comment exit 0: the round for its PR comment, written for a reader of the pull request, who never saw the hub. A file in the verdict
//   form is printed without its VERDICT: line (the heading the hub writes says the verdict): the blocking findings as a list under
//   the --blocking label, the others under the --non-blocking label, each "- `<file>:<line>` — <the parts as written>". A
//   finding about a file of the hub folder (the walkthrough or a spec, which are not in the repo) keeps its parts and its place in
//   the list, with the --page label where the file and the line stood. The labels are the hub's, in the PR language; left out, they
//   are English. A round with no finding prints nothing. A file that is not in the form, or whose verdict its findings
//   contradict (PASS with a blocking finding, CHANGES with none), is printed as it is. Either way the hub folder, the worktree, and the home folder
//   are not named in it, because the reviewer cites files by the absolute paths its brief gave it: "(hub)" for the hub folder (the
//   parent of the reviews folder the file is in), the path in the repo for a file of the worktree ("(worktree)" for the worktree
//   itself), and "(home)" for the home folder (a "~" would start a strikethrough on GitHub). Each folder is replaced as it was named
//   and as the disk resolves it (a link such as /tmp), the longest first, and only where the name ends: "<hub>-2" and "<hub>.bak" are
//   other folders. A path outside those three stays. A file outside a reviews folder is refused, and so is a label that is empty or longer than one line.
// Exit 2: "cannot parse: <reason>". Every refusal leaves every file as it was and removes its own temp file.
// The verdict file: a BOM is dropped, lines split on \r?\n, each trimmed, blank lines dropped. The first line is exactly
// "VERDICT: PASS" or "VERDICT: CHANGES"; every other line is "[blocking] " or "[non-blocking] ", then <file>:<line> or
// <file>:<line>-<line>, then what, why, fix, each after " — " (U+2014) or " – " (U+2013); from the fourth separator on, the text belongs to fix.
// A tag may name the finding's kind after a colon, "[non-blocking:structure] " (reviewer.md, "What blocks": why it does not block). The
// kind is a word of letters, digits, "_" and "-", and it changes nothing here: the finding counts and is printed as one without it. Its
// reader is the hub, which reads the saved file for its final report. No word is refused, and a tag without one is read as before:
// a refused file costs a review round, and a hub that resumes holds verdicts from before the kinds.
// A finding of only two parts after the location is read as what is wrong (with the why joined into it) and the fix; one part is refused.
// PASS with a blocking line, or CHANGES with none, is refused.
// record: the round { round, verdict, head, findings: [{ level, file, line, what: "<what> — <why>" (just "<what>" for a two-part finding), fix: "" }] } goes into the
// walkthrough's `review` array (made if missing). The first round already there with this number is replaced in its place (other entries with the same number are kept), and a non-empty fix of a finding with the same
// level, file, line, and what moves to the new one. A review that is neither missing, null, nor a list is refused. Other rounds are
// kept exactly as they are (rounds without a numeric round sort last, in their order). --from copies every entry of the earlier walkthrough's review in its order, except a numbered round whose number the target held before the copy and an unnumbered entry the target already holds as identical JSON.
// The walkthrough is written once, after every check, to a temp file next to it and renamed over it; text that would not change is not written.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const tmps = [];
const refuse = why => {
  for (const t of tmps) { try { fs.rmSync(t, { force: true }); } catch {} }
  console.log(`cannot parse: ${why}`);
  process.exit(2);
};

function read(file) {
  try { return fs.readFileSync(file, "utf8"); }
  catch (e) { return refuse(`${file} cannot be read (${e.code || e.message})`); }
}

const FINDING = /^\[(blocking|non-blocking)(?::[\w-]+)?\] (\S(?:(?! [—–] ).)*?):(\d+)(?:-(\d+))? [—–] (.+?) [—–] (?:(.+?) [—–] )?(.+)$/;

function parseVerdict(file) {
  const lines = read(file).replace(/^﻿/, "").split(/\r?\n/).map(l => l.trim()).filter(l => l !== "");
  if (lines[0] !== "VERDICT: PASS" && lines[0] !== "VERDICT: CHANGES") refuse(`${file} does not start with "VERDICT: PASS" or "VERDICT: CHANGES"`);
  const verdict = lines[0].slice("VERDICT: ".length);
  const findings = lines.slice(1).map((l, i) => {
    const m = FINDING.exec(l);
    if (!m) return refuse(`line ${i + 2} of ${file} is not "[blocking] or [non-blocking] <file>:<line> — what is wrong — why it matters — fix": ${l}`);
    return { level: m[1], file: m[2], line: Number(m[3]), where: m[4] ? `${m[2]}:${m[3]}-${m[4]}` : `${m[2]}:${m[3]}`, what: m[5], why: m[6], fix: m[7] };
  });
  const blocking = findings.filter(f => f.level === "blocking");
  if (verdict === "PASS" && blocking.length) refuse("the verdict is PASS but a finding is blocking");
  if (verdict === "CHANGES" && !blocking.length) refuse("the verdict is CHANGES but no finding is blocking");
  return { verdict, findings, blocking };
}

const show = (f, i) => `${i}. ${f.where} — ${f.what} — ${f.why === undefined ? "" : f.why + " — "}${f.fix}`;

function readWalk(file) {
  const m = read(file).match(/^\s*window\.HUB_WALK\s*=\s*([\s\S]*?);?\s*$/);
  let w;
  try { w = m && JSON.parse(m[1]); } catch { w = undefined; }
  if (!w || typeof w !== "object" || Array.isArray(w)) refuse(`${file} is not "window.HUB_WALK = <JSON object>;"`);
  return w;
}

const sameFinding = (a, b) => a.level === b.level && a.file === b.file && a.line === b.line && a.what === b.what;

function record(v, walkFile, round, head, fromFile) {
  const before = read(walkFile);
  const w = readWalk(walkFile);
  if (w.review !== undefined && w.review !== null && !Array.isArray(w.review)) refuse("the walkthrough's review is not a list");
  const review = Array.isArray(w.review) ? w.review : [];
  if (fromFile !== undefined) {
    const earlier = readWalk(fromFile).review;
    if (earlier !== undefined && earlier !== null && !Array.isArray(earlier)) refuse("the walkthrough's review is not a list");
    if (Array.isArray(earlier)) {
      const isNum = r => r !== null && typeof r === "object" && typeof r.round === "number";
      const held = new Set(review.filter(isNum).map(r => r.round));
      const texts = new Set(review.map(r => JSON.stringify(r)));
      for (const r of earlier) {
        if (isNum(r) ? held.has(r.round) : texts.has(JSON.stringify(r))) continue;
        review.push(r);
      }
    }
  }
  const old = review.find(r => r && r.round === round);
  const entry = {
    round, verdict: v.verdict, head,
    findings: v.findings.map(f => {
      const made = { level: f.level, file: f.file, line: f.line, what: f.why === undefined ? f.what : `${f.what} — ${f.why}` };
      const kept = old && Array.isArray(old.findings) ? old.findings.find(o => o && typeof o === "object" && sameFinding(o, made) && typeof o.fix === "string" && o.fix !== "") : undefined;
      return { ...made, fix: kept ? kept.fix : "" };
    }),
  };
  const rest = review.slice();
  if (old) rest[rest.indexOf(old)] = entry; else rest.push(entry);
  const num = r => r && typeof r.round === "number";
  w.review = rest.sort((a, b) => (num(a) && num(b) ? a.round - b.round : num(a) ? -1 : num(b) ? 1 : 0));
  const text = "window.HUB_WALK = " + JSON.stringify(w, null, 1) + ";\n";
  if (text === before) return w.review;
  const tmp = `${walkFile}.${process.pid}.tmp`;
  tmps.push(tmp);
  try {
    fs.writeFileSync(tmp, text);
    fs.renameSync(tmp, walkFile);
  } catch (e) { refuse(`${walkFile} cannot be written (${e.code || e.message})`); }
  return w.review;
}

const LABELS = { "--blocking": "Must change before the merge", "--non-blocking": "Notes", "--page": "A document the developer approves, which is not in this repo" };

// The saved round as a reader of the pull request gets it, or undefined when the text is not in the verdict form.
// `text` already names no folder of the machine, so a file of the hub folder starts with "(hub)".
function forReaders(text, labels) {
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/).map(l => l.trim()).filter(l => l !== "");
  if (lines[0] !== "VERDICT: PASS" && lines[0] !== "VERDICT: CHANGES") return undefined;
  const lists = { blocking: [], "non-blocking": [] }, found = { blocking: 0, "non-blocking": 0 };
  for (const l of lines.slice(1)) {
    const m = FINDING.exec(l);
    if (!m) return undefined;
    found[m[1]]++;
    const where = `${m[2]}:${m[3]}${m[4] ? "-" + m[4] : ""}`;
    // The parts stay as the reviewer wrote them. The reader cannot open a file of the hub folder, so the label says what kind of
    // file it is in place of a name; a place that holds a backtick cannot stand in code font.
    const place = m[2] === "(hub)" || m[2].startsWith("(hub)/") ? labels["--page"] : where.includes("`") ? where : "`" + where + "`";
    lists[m[1]].push(`- ${place}${l.slice(l.indexOf(where) + where.length)}`);
  }
  // A verdict its own findings contradict is not in the form (parseVerdict refuses it): it is printed as it is, so the reader sees it.
  if ((lines[0] === "VERDICT: PASS") !== (found.blocking === 0)) return undefined;
  const parts = [];
  for (const [level, label] of [["blocking", labels["--blocking"]], ["non-blocking", labels["--non-blocking"]]]) {
    if (lists[level].length) parts.push(`**${label}**\n\n${lists[level].join("\n")}`);
  }
  return parts.length ? parts.join("\n\n") + "\n" : "";
}

function comment(file, worktree, labels) {
  const text = read(file);
  const reviews = path.dirname(path.resolve(file));
  if (path.basename(reviews) !== "reviews") refuse(`${file} is not in a hub's reviews folder`);
  if (!path.isAbsolute(worktree)) refuse("--worktree must be an absolute path");
  // The home folder as the environment names it and as the account has it: HOME may point elsewhere in a sandbox.
  const homes = [];
  try { homes.push(os.homedir()); } catch {}
  try { homes.push(os.userInfo().homedir); } catch {}
  // [folder, what stands for it, whether that stays before a separator: a file of the worktree is named from the repo's root]
  const swaps = [];
  for (const [dir, name, stays] of [[path.dirname(reviews), "(hub)", true], [worktree, "(worktree)", false], ...homes.map(h => [h, "(home)", true])]) {
    if (!dir || !path.isAbsolute(dir)) continue;
    const named = path.resolve(dir);
    let real = named;
    try { real = fs.realpathSync(named); } catch {}
    for (const p of new Set([named, real])) if (p !== path.parse(p).root) swaps.push([p, name, stays]);
  }
  swaps.sort((a, b) => b[0].length - a[0].length);
  let out = text;
  for (const [p, name, stays] of swaps) {
    const re = new RegExp(p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(?:/|(?![\\w-]|\\.\\w))", "g");
    out = out.replace(re, m => (m.length === p.length ? name : stays ? name + "/" : ""));
  }
  const shown = forReaders(out, labels);
  process.stdout.write(shown === undefined ? out : shown);
}

function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  const known = { check: [], record: ["--round", "--head", "--from"], reply: ["--except"], comment: ["--worktree", ...Object.keys(LABELS)] };
  if (!known[cmd]) return refuse("usage: verdict.cjs check|record|reply|comment <verdict file> ...");
  const pos = [], opt = {};
  for (let i = 0; i < rest.length; i++) {
    if (!rest[i].startsWith("--")) { pos.push(rest[i]); continue; }
    if (!known[cmd].includes(rest[i]) || i + 1 >= rest.length || opt[rest[i]] !== undefined) return refuse(`unusable option ${rest[i]}`);
    opt[rest[i]] = rest[++i];
  }
  if (pos.length !== (cmd === "record" ? 2 : 1)) return refuse(`usage: verdict.cjs ${cmd} <verdict file>${cmd === "record" ? " <walkthrough file> --round <n> --head <sha> [--from <file>]" : cmd === "comment" ? " --worktree <path> [--blocking <label>] [--non-blocking <label>] [--page <label>]" : ""}`);
  if (cmd === "comment") {
    if (opt["--worktree"] === undefined) return refuse("usage: verdict.cjs comment <verdict file> --worktree <path>");
    const labels = {};
    for (const [name, standard] of Object.entries(LABELS)) {
      labels[name] = opt[name] === undefined ? standard : opt[name].trim();
      if (!labels[name] || /[\r\n]/.test(labels[name])) return refuse(`${name} must be one line of text`);
    }
    return comment(pos[0], opt["--worktree"], labels);
  }
  const v = parseVerdict(pos[0]);
  const lines = v.blocking.map((f, i) => show(f, i + 1));
  const places = v.blocking.map((f, i) => {
    const chars = Array.from(f.what);
    return `${i + 1}. ${f.where} — ${chars.slice(0, 60).join("")}${chars.length > 60 ? "…" : ""}`;
  });

  let held = "";
  if (cmd === "record") {
    if (!/^[1-9]\d*$/.test(opt["--round"] || "")) refuse("--round must be an integer of 1 or more");
    if (!/^[0-9a-f]{7,40}$/.test(opt["--head"] || "")) refuse("--head must be 7 to 40 lowercase hex digits");
    const review = record(v, pos[1], Number(opt["--round"]), opt["--head"], opt["--from"]);
    held = `; rounds ${review.filter(r => r && typeof r.round === "number").map(r => r.round).join(", ")}`;
  }
  if (cmd === "reply") {
    let skip = [];
    if (opt["--except"] !== undefined) {
      skip = opt["--except"].split(",").map(s => (/^[1-9]\d*$/.test(s) ? Number(s) : NaN));
      if (skip.some(n => !(n <= lines.length))) refuse(`--except must name numbers from 1 to ${lines.length}`);
    }
    const kept = lines.filter((_, i) => !skip.includes(i + 1));
    if (!kept.length) refuse("no blocking finding is left to send");
    console.log(["REVIEW:", ...kept].join("\n"));
    return;
  }
  console.log([`ok: ${v.verdict}, ${v.blocking.length} blocking, ${v.findings.length - v.blocking.length} non-blocking${held}`, ...places].join("\n"));
}

// findings.cjs reads the same saved files, by the same form.
module.exports = { FINDING };
if (require.main === module) {
  try { main(); }
  catch (e) { refuse(`unexpected (${e && e.message})`); }
}
