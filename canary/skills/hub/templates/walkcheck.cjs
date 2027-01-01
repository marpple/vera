#!/usr/bin/env node
/* Checks a walkthrough data file against the worker's committed head, before anyone shows it to the developer.
   Usage: node <hub>/walkcheck.cjs <hub>/walkthroughs/<id>-w<n>.js <worktree path> origin/<base> [--left <untracked path>]...
   --left names, by its path from the top of the worktree, one untracked file that a refused rm left over. The hub alone decides that one
   passes. It covers the one entry git prints, and never a change to a file git tracks. A folder that is a git repository of its own is
   such an entry: it is named with the slash at its end (clone/) and passes as a whole.
   Exit 1: it prints one line per problem in the walkthrough. Exit 0: it prints "ok", and under it at most one line "note: ..." about the
   writing, which is no problem of the file. Exit 2: the check could not run (wrong arguments, or the
   data file, the worktree path, or the base ref is unusable): it prints one line "cannot check: <reason>" and writes nothing. That line is
   about how it was run, not about the walkthrough. It never changes the worktree.
   On "ok" it also writes <id>-w<n>.diff.js beside the data file: the per-file diff and the lines of the code guide the page shows,
   taken from git. */
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const { execFileSync } = require("child_process");

const [file, wt, base, ...more] = process.argv.slice(2);
const cannot = why => { console.log(`cannot check: ${why}`); process.exit(2); };
if (!file || !wt || !base || more.length % 2 || more.some((a, i) => i % 2 === 0 && a !== "--left")) cannot("usage: walkcheck.cjs <data.js> <worktree> origin/<base> [--left <untracked path>]...");
const left = more.filter((_, i) => i % 2);
const problems = [];
// GIT_DIFF_OPTS would win over the lines of context asked for below.
const runWith = (conf, ...a) => execFileSync("git", ["-c", "core.quotePath=false", ...conf.flatMap(c => ["-c", c]), "-C", wt, ...a], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, GIT_DIFF_OPTS: "" } });
const run = (...a) => runWith([], ...a);
// A git command that fails here is not a problem in the walkthrough: the check cannot be made.
const gitWith = (conf, ...a) => {
  try { return runWith(conf, ...a); } catch (e) { return cannot(`git ${a[0]} failed in ${wt}: ${String(e.stderr || e.message).trim().split("\n")[0]}`); }
};
const git = (...a) => gitWith([], ...a);
// The user's git config must not change the answer. These pin what git does by default, as diffhash.cjs does; the settings
// in DIFF_CONF have no flag. What the repo's own .gitattributes says still holds, since it is everyone's, and so do the
// diff.<driver>.binary and diff.<driver>.xfuncname of a driver it names, which the user's config defines.
const DIFF_CONF = ["core.attributesFile=/dev/null", "core.bigFileThreshold=512m", "diff.suppressBlankEmpty=false"];
const DIFF = ["diff", "--no-renames", "--submodule=short", "--ignore-submodules=none", "--diff-algorithm=myers", "--no-relative", "-O/dev/null"];
const PATCH = ["--no-ext-diff", "--no-color", "--no-textconv", "--src-prefix=a/", "--dst-prefix=b/", "--unified=3", "--inter-hunk-context=0", "--indent-heuristic"];

// 0. The check can run: the data file is readable, the path is a git worktree, and the base ref is a commit.
let text = "";
try { text = fs.readFileSync(file, "utf8"); } catch (e) { cannot(`the data file ${file} ${e.code === "ENOENT" ? "does not exist" : `cannot be read (${e.code || e.message})`}`); }
let inside = "";
try { inside = run("rev-parse", "--is-inside-work-tree").trim(); } catch { /* not a repo: reported below */ }
if (inside !== "true") cannot(`${wt} is not a git work tree (or does not exist)`);
try { run("rev-parse", "--verify", "--quiet", `${base}^{commit}`); } catch { cannot(`the base ref ${base} does not resolve to a commit in ${wt}: run git fetch origin, or check the ref`); }

// 1. Plain data only: the page runs this file as a script, so anything but JSON could execute.
let D = null;
const m = text.match(/^\s*window\.HUB_WALK\s*=\s*([\s\S]*?);?\s*$/);
try { D = m ? JSON.parse(m[1]) : null; } catch { D = null; }
if (!D || typeof D !== "object") {
  console.log("not plain JSON data: write the file as `window.HUB_WALK = <JSON.stringify output>;` with nothing else");
  process.exit(1);
}
const arr = x => Array.isArray(x) ? x : [];
// The entries of a list of records that are objects. Any other entry (null, an array, a string, a number) is a problem
// named by its place: the page reads fields off each entry.
const isObj = e => !!e && typeof e === "object" && !Array.isArray(e);
const objs = (x, where) => arr(x).filter((e, i) => isObj(e) || (problems.push(`${where}[${i}]: not an object`), false));

// 2. Required fields.
for (const k of ["item", "round", "title", "head", "base", "files"]) if (D[k] === undefined || D[k] === "") problems.push(`missing field: ${k}`);
const purpose = isObj(D.purpose) ? D.purpose : {};
const spec = objs(purpose.spec, "purpose.spec");
if (D.kind !== "docs" && !spec.length) problems.push("missing field: purpose.spec");
// Lists of records only the page reads: their entries must be objects too.
for (const k of ["design", "data", "injections", "risks", "qa"]) objs(D[k], k);
objs(purpose.notHere, "purpose.notHere");
// What is not verified: a sentence, as a round of an earlier template has it, or { what, risk, check }.
const said = x => typeof x === "string" && !!x.trim();
if (D.unverified !== undefined && !Array.isArray(D.unverified)) problems.push("unverified: not a list");
arr(D.unverified).forEach((u, i) => {
  if (said(u)) return;
  if (!isObj(u) || !said(u.what)) return problems.push(`unverified[${i}]: write { what, risk, check }: what is not verified, what can go wrong because of it, and who can check it, when and how`);
  for (const k of ["risk", "check"]) if (u[k] !== undefined && !said(u[k])) problems.push(`unverified[${i}].${k}: not a sentence: write one, or leave ${k} out`);
});
// A spec line no test can prove says how it was kept.
for (const s of spec) if (s.check !== undefined && !said(s.check)) problems.push(`purpose.spec ${s.id}: check is not a sentence: say how the line was kept, or leave check out`);
objs(D.review, "review").forEach(r => objs(r.findings, `review[${arr(D.review).indexOf(r)}].findings`));

// 3. The worktree is clean and at the walkthrough's head.
// A submodule's `ignore` in the user's config is set aside, and the one in the repo's .gitmodules holds: a flag would set both
// aside. New files are asked for by a setting too: git hands it down to each submodule, and no flag.
const ofRepo = key => { try { return run("config", "--blob", "HEAD:.gitmodules", "--get", key).trim(); } catch { return "none"; } }; // not set there
const ignores = git("config", "--list", "--name-only", "-z").split("\0").filter(k => /^submodule\..*\.ignore$/.test(k)).map(k => `${k}=${ofRepo(k)}`);
// Each entry is two letters, a space and the path as it is on disk ("??" for an untracked one). Without renames every entry holds one path.
const dirty = gitWith(["status.showUntrackedFiles=all", "diff.ignoreSubmodules=none", ...ignores], "status", "--porcelain", "--no-renames", "-z").split("\0").filter(Boolean)
  .map(e => ({ path: e.slice(3), untracked: e.startsWith("?? ") })).filter(e => !(e.untracked && left.includes(e.path)));
if (dirty.length) {
  const names = dirty.slice(0, 10).map(e => (/^[\w@%+=:,.\/-]+$/.test(e.path) ? e.path : JSON.stringify(e.path)) + (e.untracked ? " (untracked)" : "")).join(", ");
  problems.push(`the worktree has uncommitted changes: commit them or leave them out, then write the walkthrough again: ${names}${dirty.length > 10 ? `, and ${dirty.length - 10} more` : ""}${dirty.some(e => e.untracked) ? ". A worker commits an untracked file or tells the hub, never passes it: the hub alone names one (--left <path>), if a refused rm left it over" : ""}`);
}
const head = git("rev-parse", "HEAD").trim();
if (!/^[0-9a-f]{7,40}$/.test(String(D.head || "")) || !head.startsWith(String(D.head))) problems.push(`head ${D.head} is not the worktree's head ${head.slice(0, 7)}`);

// 4. Every file:line exists at the head, and every code excerpt equals the file from that line.
const lines = new Map();
const fileLines = f => {
  if (!lines.has(f)) {
    let src = null;
    // A folder also answers `git show HEAD:<path>` (with its listing), so ask for a file first.
    try { src = run("cat-file", "-t", `HEAD:${f}`).trim() === "blob" ? run("show", `HEAD:${f}`) : null; } catch { src = null; }
    lines.set(f, src === null ? null : src.replace(/\n$/, "").split("\n"));
  }
  return lines.get(f);
};
const norm = s => s.replace(/\s+$/, "");
const refs = [
  ...objs(D.flow, "flow").map(s => ({ ...s, where: "flow" })),
  ...objs(D.edges, "edges").flatMap(e => objs(e.steps, `edges[${arr(D.edges).indexOf(e)}].steps`).map(s => ({ ...s, where: `edges "${e.name}"` }))),
  ...objs(D.tests, "tests").map(s => ({ ...s, where: "tests" })),
  ...objs(D.changes, "changes").filter(c => !c.removed).map(s => ({ ...s, where: "changes" })),
];
for (const s of refs) {
  if (!s.file) continue;
  const L = fileLines(s.file);
  const n = Number(s.line);
  if (!L) { problems.push(`${s.where}: ${s.file}:${s.line} — the file does not exist at the head`); continue; }
  if (!Number.isInteger(n) || n < 1 || n > L.length) { problems.push(`${s.where}: ${s.file}:${s.line} — the file has ${L.length} lines`); continue; }
  if (typeof s.code === "string" && s.code !== "") {
    const want = s.code.replace(/\n$/, "").split("\n");
    const got = L.slice(n - 1, n - 1 + want.length);
    const k = want.findIndex((w, i) => norm(w) !== norm(got[i] ?? ""));
    if (k >= 0) problems.push(`${s.where}: ${s.file}:${n + k} — the excerpt says ${JSON.stringify(want[k])} but the file says ${JSON.stringify(got[k] ?? "(end of file)")}`);
  }
}

// A test names the spec lines it proves: one id, or a list of ids. The page counts a spec line that no test names as untested.
const isId = x => typeof x === "string" || typeof x === "number";
arr(D.tests).forEach((t, i) => { if (isObj(t) && t.spec !== undefined && t.spec !== null && !isId(t.spec) && !(Array.isArray(t.spec) && t.spec.every(isId))) problems.push(`tests[${i}]: spec ${JSON.stringify(t.spec)} — write one spec id ("C3") or a list of ids (["C3", "P1"]), and leave spec out when the test proves no spec line`); });
// The page ties an injection to a test by name: the whole name, or its start up to a space (secPromise in walkthrough.html).
const names = arr(D.tests).filter(isObj).map(t => t.test).filter(n => typeof n === "string");
const isTest = r => typeof r === "string" && !!r.trim() && names.some(n => n === r || (n.startsWith(r) && /^\s/.test(n.slice(r.length))));
arr(D.injections).forEach((e, i) => {
  if (!isObj(e) || e.red === undefined || e.red === null) return;
  if (!Array.isArray(e.red)) problems.push(`injections[${i}].red: not a list`);
  else for (const r of e.red) if (!isTest(r)) problems.push(`injections[${i}]: red ${JSON.stringify(r)} is no test of this round: write the name as it stands in tests, whole or cut before a space, or add that test to tests`);
});
// Each row of tests names a test that its file holds (#950). A right name that is stopped costs a worker more than a wrong one that is missed, and
// helpers, wrappers and runners differ, so the check does not ask who makes a test of a text. A name is a problem only when no text of its file
// accounts for it. What code fills in (a template literal, "+", %i, an escape) is a gap in a text. A text accounts for a name that holds its fixed
// parts in their order, as whole words,
// - at the end of the name, after any words, such as a describe or a channel;
// - at its start, before at most FEW words, or any number where the text ends in a gap;
// - or anywhere, when they are a third of its letters or more: a helper adds a channel or a case, and that is seldom twice as long as the title.
// Past a " > " a test of a group stands, which the text of the group does not account for. A text that begins or ends in a gap needs a part of three
// letters, and at most FEW words in front. The first argument of test() is a title as it stands: it takes words in front, a bracket behind, and any
// number of words in its gaps. A row may also leave out the gaps at the ends of a text.
// The check says nothing about a file that is not JavaScript or TypeScript, one that calls no test, one that calls a test whose title is a gap
// alone (a variable, a function), nor about a mechanical round, whose rows are a suite. It also says nothing when it fails itself, or needs
// more than STEPS to read a file: texts that nothing closes, one in the other, double the work each time.
const GAP = "\0", LETTER = /[\p{L}\p{N}]/u, LETTERS = /[\p{L}\p{N}]{3}/u, FEW = 5, STEPS = 3e7, flat = s => s.replace(/\s+/g, " ").trim();
const wordsOf = s => s.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
let steps = 0;
const count = () => { if (++steps > STEPS) throw Error("too long to read"); };
// The place of the first of `stops` from i on that stands in no text and in no bracket, or -1.
const until = (s, i, stops) => {
  for (let deep = 0; i < s.length; i++) {
    count();
    if (!deep && stops.includes(s[i])) return i;
    const t = /["'`]/.test(s[i]) && readText(s, i);
    if (t) i = t.end - 1;
    else if ("([{".includes(s[i])) deep++;
    else if (")]}".includes(s[i]) && --deep < 0) return -1;
  }
  return -1;
};
// The text whose opening quote stands at i, with a GAP for what code fills in, or null when nothing closes it.
const readText = (s, i) => {
  for (let text = "", q = s[i], k = i + 1; k < s.length && (q === "`" || s[k] !== "\n"); k++) {
    count();
    if (s[k] === q) return { text, end: k + 1 };
    if (s[k] === "\\") {
      const own = s.slice(k + 1, k + 10).match(/^(?:u\{\w+\}|u\w{4}|x\w\w|[^])/)?.[0] ?? "";
      text += /["'`$]/.test(own) ? own : GAP; k += own.length;
    }
    else if (q === "`" && s.startsWith("${", k)) { k = until(s, k + 2, "}"); text += GAP; if (k < 0) return null; }
    else text += s[k];
  }
  return null;
};
// The same with what "+" puts before it and behind it. `end` is where it stops, or 0 where something else than a text follows a "+".
const readSum = (s, i) => {
  let t = readText(s, i), text = (/\+\s*$/.test(s.slice(Math.max(0, i - 40), i)) ? GAP : "") + (t?.text ?? "");
  let end = t?.end;
  while (t) {
    const plus = s.slice(t.end, t.end + 200).match(/^\s*\+\s*/);
    if (!plus) break;
    const k = t.end + plus[0].length;
    t = /["'`]/.test(s[k]) ? readText(s, k) : null;
    text += t ? t.text : GAP;
    end = t ? t.end : 0;
  }
  return { title: flat(text), end };
};
// The fixed parts of a title, between its gaps: %i and $name stand for a case of test.each.
const partsOf = title => title.split(/\0|%[\w#$%]|\$[\w#.]+/).map(p => p.trim());
// A call of test(), with a dot before it in $1. After a space it is one only where a statement begins: "without it (the page)" is prose.
const CALL = /(?:(\.)|(?<![\w$.])(?:Deno\.)?)(?:test|it|specify)(?:\s*\.\s*(?!before|after|use\b|extend\b|configure\b|describe\b|setTimeout\b|mock\b)\w+)*(?:(?=[(`<])|(?<=(?:^|[;{}()>]|\b(?:await|return|else))[ \t]*[\w.]+)\s+(?=\())/gm;
const readFile = L => {
  const src = L.map(l => /^\s*\/\//.test(l) ? "" : l).join("\n"), tests = []; // a test that is commented out is none
  // The place after the type arguments of TypeScript and white space.
  const skip = i => {
    for (let deep = 0; i < src.length && (deep || src[i] === "<"); i++) if (src[i] === "<") deep++; else if (src[i] === ">" && src[i - 1] !== "=") deep--;
    while (/\s/.test(src[i] ?? "")) i++;
    return i;
  };
  for (const m of src.matchAll(CALL)) {
    let i = skip(m.index + m[0].length);
    if (/\.\s*(?:each|for|\w*[iI]f)\s*$/.test(m[0])) { // its cases or its condition come first, then the title
      const end = src[i] === "`" ? readText(src, i)?.end : until(src, i + 1, ")") + 1;
      i = end ? skip(end) : src.length;
      if (src[i] !== "(") { tests.push({ title: GAP, at: m.index }); continue; }
    }
    if (src[i] !== "(") continue;
    const end = until(src, i + 1, ",)"), arg = src.slice(i + 1, end), q = arg.search(/["'`]/);
    if (m[1] && src[end] === ")" && !/^\s*(?:\{|async\b|function\b)|=>/.test(arg)) continue; // /x/.test(text) is a pattern
    const sum = readSum(src, i + 1 + q), plus = until(src, i + 1, "+,)");
    // A title that begins with no text and no "+", or goes on after its text, is made by code that is not read here.
    const read = q >= 0 && (!arg.slice(0, q).trim() || plus < i + 1 + q) && (!sum.end || !src.slice(sum.end, end).trim());
    tests.push({ title: end < 0 || !read ? GAP : sum.title, at: m.index, text: i + 1 + q });
  }
  const direct = new Set(tests.map(x => x.text)), others = [...src.matchAll(/["'`]/g)].filter(m => !direct.has(m.index));
  return { src, tests, texts: [...new Set(others.map(m => readSum(src, m.index).title))].map(partsOf).filter(p => p.some(x => LETTER.test(x))) };
};
// Where the fixed parts stand in the name in their order, as what is before and behind them, or null. With `last` they end the name.
const find = (parts, name, last) => {
  const own = parts.filter(Boolean), free = k => !LETTER.test(name[k] ?? "");
  let k = 0, from = -1;
  return own.every((p, i) => {
    for (let at = name.indexOf(p, k); at >= 0; at = name.indexOf(p, at + 1)) {
      const end = at + p.length, edge = i === own.length - 1;
      if ((i || !parts[0] || free(at - 1)) && (!edge || (last ? end === name.length : !parts.at(-1) || free(end)))) { k = end; if (!i) from = at; return true; }
    }
    return false;
  }) ? [name.slice(0, from), name.slice(k)] : null;
};
const size = s => s.replace(/[^\p{L}\p{N}]/gu, "").length, few = s => wordsOf(s).length <= FEW;
const accounts = (parts, name, test) => {
  const at = find(parts, name), [first, last] = [parts[0], parts.at(-1)];
  if (!at || !test && !(first && last) && !parts.some(p => LETTERS.test(p))) return false;
  const [front, behind] = at;
  if (test && !last || find(parts, name, true) && (first || test || few(front))) return true;
  if (test) return /^\s*[(\[].*[)\]]$/.test(behind);
  if (/[>\u203a]/.test(behind)) return false;
  return 3 * size(parts.join("")) >= size(name) || !LETTER.test(front) && few(behind) || !last && few(front);
};
const trim = (p, side) => p.replace(side ? /[^\p{L}\p{N}]+$/u : /^[^\p{L}\p{N}]+/u, "");
// Whether the name is the title without what stands outside one of its gaps, at one end or at both.
const shortened = (parts, name) => {
  const own = trim(trim(name), 1), n = parts.length - 1;
  for (let i = 0; i <= n; i++) {
    const from = trim(parts[i]);
    if (i && !from || !own.startsWith(trim(from, 1))) continue;
    for (let j = n; j >= i; j--) {
      const cut = parts.slice(i, j + 1), to = trim(parts[j], 1);
      if (!i && j === n || j < n && !to) continue;
      cut[0] = from; cut[j - i] = i === j ? trim(from, 1) : to;
      const at = LETTERS.test(cut.join(" ")) && find(cut, own, !!cut.at(-1));
      if (at && !at[0] && (!cut.at(-1) || !at[1])) return true;
    }
  }
  return false;
};
const filesRead = new Map();
if (D.kind !== "mechanical") arr(D.tests).forEach((t, i) => {
  if (!isObj(t) || !said(t.test) || !/\.[cm]?[jt]sx?$/.test(t.file || "") || !fileLines(t.file)) return;
  try {
    if (!filesRead.has(t.file)) { steps = 0; filesRead.set(t.file, null).set(t.file, readFile(fileLines(t.file))); } // null, and so silent, when reading fails
    const { src, tests, texts } = filesRead.get(t.file), titles = tests.map(x => partsOf(x.title)), name = flat(t.test);
    if (!tests.length || titles.some(p => accounts(p, name, true) || shortened(p, name)) || texts.some(p => accounts(p, name) || shortened(p, name))) return;
    // The closest is the one that shares most words with the name, and none when that is under a third of them.
    const mine = new Set(wordsOf(name)), near = x => { const w = new Set(wordsOf(x.title)); return 2 * [...w].filter(y => mine.has(y)).length / (w.size + mine.size || 1); };
    const best = tests.reduce((a, b) => near(b) > near(a) ? b : a), closest = `; the closest there is ${JSON.stringify(best.title.replaceAll(GAP, "…"))} (line ${src.slice(0, best.at).split("\n").length})`;
    problems.push(`tests[${i}]: ${JSON.stringify(t.test)} is no test of ${t.file} at the head${near(best) < 1 / 3 ? "" : closest}. Write the name as that file has it, or give the file that holds the test`);
  } catch { /* a fault of this check stops nobody */ }
});
// Two steps of the flow with one name at one line are one step written twice.
arr(D.flow).forEach((f, i) => { const j = arr(D.flow).findIndex(g => isObj(f) && isObj(g) && f.title && f.file && g.title === f.title && g.file === f.file && Number(g.line) === Number(f.line)); if (j >= 0 && j < i) problems.push(`flow[${i}]: the same title at the same line as flow[${j}] (${f.file}:${f.line}): leave one out, or say what differs`); });

// 5. The structure map names real files, known layers, and nodes that exist.
const map = D.map && typeof D.map === "object" ? D.map : {};
const nodes = objs(map.nodes, "map.nodes");
const layers = arr(map.layers), ids = new Set(nodes.map(n => n.id));
if (["behaviour", "schema"].includes(D.kind) && !nodes.length) problems.push("missing field: map.nodes (the modules this PR touches)");
for (const n of nodes) {
  if (!n.id || !n.label) problems.push(`map: a node needs id and label (${JSON.stringify(n)})`);
  if (!layers.includes(n.layer)) problems.push(`map: node ${n.id} has layer ${JSON.stringify(n.layer)}, which is not in map.layers`);
  if (!["new", "changed", "existing"].includes(n.state)) problems.push(`map: node ${n.id} needs state new, changed, or existing`);
  if (n.file && !fileLines(n.file)) problems.push(`map: node ${n.id} — ${n.file} does not exist at the head`);
}
for (const l of objs(map.links, "map.links")) for (const end of [l.from, l.to]) if (!ids.has(end)) problems.push(`map: link ${l.from} → ${l.to} names ${JSON.stringify(end)}, which is not a node id`);

// 6. The code guide: chapters that lead through the change, each over real lines. Its lines go into the diff file for the page.
const MAX_PART = 200; // the page draws no more lines of one part
const inGuide = new Map(); // "file:line" -> true, and the code of each part
const guideCode = [];
const list = (x, where) => { if (x !== undefined && !Array.isArray(x)) problems.push(`${where}: not a list`); return objs(x, where); };
const guide = list(D.guide, "guide");
const before = problems.length;
if (["behaviour", "schema"].includes(D.kind) && !guide.length) problems.push('missing field: guide (the code explained in reading order: [{ title, text, parts: [{ file, from, to, notes: [{ line, text }] }] }])');
guide.forEach((c, i) => {
  const at = `guide[${i}]`;
  for (const k of ["title", "text"]) if (typeof c[k] !== "string" || !c[k].trim()) problems.push(`${at}: missing ${k}`);
  const parts = list(c.parts, `${at}.parts`);
  if (!parts.length) problems.push(`${at}: missing parts (the lines of code this chapter explains)`);
  for (const p of parts) {
    const L = p.file ? fileLines(p.file) : null, from = p.from, to = p.to;
    if (!L) { problems.push(`${at}: ${p.file} does not exist at the head`); continue; }
    if (typeof from !== "number" || typeof to !== "number") { problems.push(`${at}: ${p.file} — from and to must be numbers, without quotes`); continue; }
    if (!Number.isInteger(from) || !Number.isInteger(to) || from < 1 || to < from || to > L.length) { problems.push(`${at}: ${p.file} lines ${from} to ${to} — the file has ${L.length} lines`); continue; }
    if (to - from >= MAX_PART) { problems.push(`${at}: ${p.file} lines ${from} to ${to} — a part holds at most ${MAX_PART} lines: split it`); continue; }
    for (let n = from; n <= to; n++) inGuide.set(`${p.file}:${n}`, true);
    guideCode.push({ file: p.file, from, lines: L.slice(from - 1, to) });
    for (const n of list(p.notes, `${at}.parts.notes`)) {
      if (typeof n.line !== "number") { problems.push(`${at}: a note in ${p.file} — line must be a number, without quotes`); continue; }
      if (!Number.isInteger(n.line) || n.line < from || n.line > to) problems.push(`${at}: the note at ${p.file}:${n.line} is outside its part (${from} to ${to})`);
      if (typeof n.text !== "string" || !n.text.trim()) problems.push(`${at}: the note at ${p.file}:${n.line} has no text`);
    }
  }
});
// A step of the flow opens its lines in the guide, so the guide holds them (asked once the guide itself is right).
if (guide.length && problems.length === before) arr(D.flow).forEach((f, i) => {
  if (isObj(f) && f.file && fileLines(f.file) && !inGuide.has(`${f.file}:${f.line}`)) problems.push(`flow[${i}]: ${f.file}:${f.line} is in no part of the guide: add the part that explains it`);
});

// What the page draws the flow with: the part a step runs in, and the step an edge case leaves from.
arr(D.flow).forEach((f, i) => { if (isObj(f) && f.node !== undefined && !ids.has(f.node)) problems.push(`flow[${i}]: node ${JSON.stringify(f.node)} is not a node id of the map`); });
arr(D.edges).forEach((e, i) => { if (isObj(e) && e.step !== undefined && !(Number.isInteger(e.step) && e.step >= 1 && e.step <= arr(D.flow).length)) problems.push(`edges[${i}]: step ${JSON.stringify(e.step)} — the flow has steps 1 to ${arr(D.flow).length}; leave step out when the case leaves from none`); });

// 7. Words the developer can read: every spec line has a short title, and every code such as C03 says what it stands for.
if (D.kind !== "docs") for (const s of spec) if (typeof s.title !== "string" || !s.title.trim()) problems.push(`purpose.spec ${s.id}: missing title (what this line promises, in a few plain words)`);
const terms = isObj(D.terms) ? D.terms : {};
for (const [k, t] of Object.entries(terms)) for (const f of ["name", "means"]) if (!isObj(t) || typeof t[f] !== "string" || !t[f].trim()) problems.push(`terms ${k}: missing ${f}`);
// The ids the page explains by itself: this round's spec lines, this item, and the hub's other items.
const known = new Set([String(D.item), ...spec.flatMap(s => [String(s.id), ...String(s.id).split(/[^A-Za-z0-9_.-]+/)])]);
try {
  const ctx = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(path.dirname(path.resolve(file)), "..", "state.js"), "utf8"), ctx, { timeout: 1000, microtaskMode: "afterEvaluate" });
  for (const l of arr(ctx.window.HUB_STATE.lanes)) for (const i of arr(l.items)) known.add(String(i.id));
} catch { /* no state.js beside the walkthroughs: only this file's own ids are known */ }
const PAIR = /(?<![\w.\/#-])[A-Z]{1,2}\d{1,3}(?:\/[A-Z]{1,2}\d{1,3})+(?![\w\/-]|\.\w)/g; // "C7/C8" is two codes, not a path
const CODE = /(?<![\w.\/#-])[A-Z]{1,2}\d{1,3}(?![\w\/-]|\.\w)/g;
const pick = (xs, ...ks) => arr(xs).filter(isObj).flatMap(x => ks.map(k => x[k]));
const prose = {
  title: [D.title], purpose: [purpose.why, purpose.after, ...pick(spec, "title", "text", "check"), ...pick(purpose.notHere, "what")], changes: pick(D.changes, "what", "why"),
  map: [...pick(map.nodes, "label"), ...pick(map.links, "label")], flow: pick(D.flow, "title", "note"), edges: [...pick(D.edges, "name"), ...arr(D.edges).filter(isObj).flatMap(e => pick(e.steps, "title"))],
  guide: [...pick(guide, "title", "text"), ...guide.flatMap(c => arr(c.parts).filter(isObj).flatMap(p => pick(p.notes, "text")))],
  design: pick(D.design, "decision", "why", "rejected"), data: pick(D.data, "stores", "safe"), tests: pick(D.tests, "asserts"), injections: pick(D.injections, "broke"),
  risks: pick(D.risks, "guard"), unverified: [...arr(D.unverified), ...pick(D.unverified, "what", "risk", "check")], followups: arr(D.followups), files: pick(D.files, "role"), terms: Object.values(terms).filter(isObj).flatMap(t => [t.name, t.means]),
};
const unexplained = new Map();
for (const [where, texts] of Object.entries(prose)) for (const t of texts) if (typeof t === "string")
  for (const [w] of t.replace(/`[^`]+`/g, " ").replace(PAIR, w => w.replace(/\//g, " ")).matchAll(CODE)) if (!known.has(w) && !Object.hasOwn(terms, w)) unexplained.set(w, (unexplained.get(w) || new Set()).add(where));
for (const [w, at] of unexplained) problems.push(`terms: ${w} (in ${[...at].join(", ")}) is not explained: add terms["${w}"] = { name, means }, write what it stands for instead, or put it in backticks when it is code`);

// A text over its number takes more than about 2 lines of the page in a window of the usual width. A full-width character (Hangul, kana, Han)
// counts 2 and any other 1, about as wide as the page draws them. A name or a path in backticks is left out, since the writer cannot shorten
// it: a span with a space in it is a command or a phrase, and counts. The page writes a term's name before its code (walkthrough.html,
// say()), so each code that "terms" explains counts with the width of its name: a sentence is measured as wide as it is drawn. A spec line's
// id gets no name there. The page writes no name into a term's name, into its meaning, which stands in a tooltip, or into the result's
// first sentence, which it draws as it stands: those are measured by their own letters.
// The numbers are the template's: a label 50, the title 80, a chapter's text 210, every other sentence 140.
// The spec line's own text, code, commands, test names, a red and what the hub writes (qa, review) have none.
// walkthrough.html holds the same WIDE and the same wide(), for the result of the full check: change both together.
const WIDE = /[\u1100-\u11ff\u2e80-\u9fff\uac00-\ud7af\uf900-\ufaff\uff01-\uff60\uffe0-\uffe6\u{20000}-\u{3fffd}]/u;
const wide = t => [...String(t ?? "").normalize("NFC").replace(/`[^`\s]*`/g, "")].reduce((n, c) => n + (WIDE.test(c) ? 2 : 1), 0);
// walkthrough.html finds a code with the same pattern (say()) and reaches a term's name the same way (term()): change them together.
const NAMED = /(?<![\w.\/#-])[A-Z][A-Z0-9_-]*(?![\w\/-])/g;
const specIds = new Set(spec.map(s => String(s.id)));
const nameOf = w => { const t = Object.hasOwn(terms, w) ? terms[w] : null, n = isObj(t) && typeof t.name === "string" ? t.name : ""; return n.replace(/\s*[(（]\s*([A-Za-z0-9_-]+)\s*[)）]\s*$/, (m, c) => c === w ? "" : m).trim() || n; };
// The page draws a name as it stands, backticks too, so the name counts in full where it is added.
const full = t => [...String(t ?? "").normalize("NFC")].reduce((n, c) => n + (WIDE.test(c) ? 2 : 1), 0);
const nameWide = t => [...t.replace(/`[^`]+`/g, " ").replace(PAIR, w => w.replace(/\//g, " ")).matchAll(NAMED)].reduce((n, [w]) => n + (specIds.has(w) ? 0 : full(nameOf(w))), 0);
// The template asks for one register, and in Korean for the formal polite style, whose sentences end in "-mnida". A sentence that ends in
// "-da" is in the plain form unless "-mni" stands before it: PLAIN reads the letters apart (NFD), where the polite ending is the closing
// "b" of a syllable (U+11B8), then "ni", then "da". So "anida" is plain and "animnida" is not. A quoted line or a name can end so too, and a
// script cannot tell them from a sentence: such a text is named in a note under "ok", and is no problem. A label is no sentence, and what
// stands in backticks is left out, as in the width. A sentence ends at a stop, also one that a quote or a bracket closes, and at a line
// break; what closes it is passed over, and so is a bracket at its end ("... (D4).").
const PLAIN = /(?<!\u11B8\u1102\u1175)\u1103\u1161$/, CLOSES = /[\s.?!"'\u2019\u201D\u2026)\]\u300D\u300F:;,]/, plain = [];
const open = s => { let e = s.length; while (e && CLOSES.test(s[e - 1])) e--; return s.slice(0, e); };
const plainEnd = t => t.normalize("NFC").replace(/`[^`]*`/g, "x").split(/(?<=[.?!]["'\u2019\u201D)\]\u300D\u300F]{0,3})\s+|\n+/).some(s => { const e = open(s); return [e, open(e.replace(/[(\[][^()\[\]]*$/, ""))].some(x => PLAIN.test(x.normalize("NFD"))); });
// bare: a text into which the page writes no name.
const fit = (max, where, t, bare) => {
  if (typeof t !== "string") return;
  const named = bare ? 0 : nameWide(t), w = wide(t) + named;
  if (w <= max) { if (max > 50 && plainEnd(t)) plain.push(where); return; } // a text over its number is a problem, and no note is printed beside one
  problems.push(`${where}: ${w} wide, at most ${max} (a Hangul, kana or Han character counts 2, any other 1, a name or path in backticks none${named ? `, and the page writes a term's name before its code: ${named} of the ${w}` : ""}): say less, not the same in clipped words`);
};
const each = (xs, where, f) => arr(xs).forEach((x, i) => { if (isObj(x)) f(x, `${where}[${i}]`); });
fit(80, "title", D.title);
for (const k of ["why", "after"]) fit(140, `purpose.${k}`, purpose[k]);
for (const s of spec) { fit(50, `purpose.spec ${s.id}: title`, s.title); fit(140, `purpose.spec ${s.id}: check`, s.check); }
each(purpose.notHere, "purpose.notHere", (x, at) => fit(140, `${at}.what`, x.what));
each(D.changes, "changes", (x, at) => { fit(140, `${at}.what`, x.what); fit(140, `${at}.why`, x.why); });
for (const [k, t] of Object.entries(terms)) if (isObj(t)) { fit(50, `terms ${k}: name`, t.name, true); fit(140, `terms ${k}: means`, t.means, true); }
each(map.nodes, "map.nodes", (x, at) => fit(50, `${at}.label`, x.label));
each(map.links, "map.links", (x, at) => fit(50, `${at}.label`, x.label));
each(D.flow, "flow", (x, at) => { fit(140, `${at}.title`, x.title); fit(140, `${at}.note`, x.note); });
each(D.edges, "edges", (e, at) => { fit(50, `${at}.name`, e.name); each(e.steps, `${at}.steps`, (x, at2) => fit(140, `${at2}.title`, x.title)); });
each(D.guide, "guide", (c, at) => { fit(140, `${at}.title`, c.title); fit(210, `${at}.text`, c.text); each(c.parts, `${at}.parts`, p => each(p.notes, "", n => fit(140, `${at}: the note at ${p.file}:${n.line}`, n.text))); });
each(D.design, "design", (x, at) => { for (const k of ["decision", "why", "rejected"]) fit(140, `${at}.${k}`, x[k]); });
each(D.data, "data", (x, at) => { fit(140, `${at}.stores`, x.stores); fit(140, `${at}.safe`, x.safe); });
each(D.tests, "tests", (x, at) => fit(140, `${at}.asserts`, x.asserts));
each(D.injections, "injections", (x, at) => fit(140, `${at}.broke`, x.broke));
fit(140, "verify.summary", isObj(D.verify) ? D.verify.summary : undefined, true);
each(D.risks, "risks", (x, at) => fit(140, `${at}.guard`, x.guard));
arr(D.unverified).forEach((u, i) => { if (isObj(u)) for (const k of ["what", "risk", "check"]) fit(140, `unverified[${i}].${k}`, u[k]); else fit(140, `unverified[${i}]`, u); });
arr(D.followups).forEach((t, i) => fit(140, `followups[${i}]`, t));
each(D.files, "files", (x, at) => fit(50, `${at}.role`, x.role));

// 8. files equals the diff against the base, path by path and count by count. -z gives each path as it is on disk, never quoted.
const diff = new Map();
for (const row of gitWith(DIFF_CONF, ...DIFF, "--numstat", "-z", `${base}...HEAD`).split("\0").filter(Boolean)) {
  const [a, r, ...p] = row.split("\t"); // a path may hold a tab
  diff.set(p.join("\t"), { a: a === "-" ? 0 : Number(a), r: r === "-" ? 0 : Number(r) });
}
const listed = new Map(objs(D.files, "files").map(f => [f.path, f]));
for (const [p, { a, r }] of diff) {
  const f = listed.get(p);
  if (!f) problems.push(`files: ${p} changed (+${a} −${r}) but is not listed`);
  else if (Number(f.added) !== a || Number(f.removed) !== r) problems.push(`files: ${p} is listed as +${f.added} −${f.removed} but the diff says +${a} −${r}`);
}
for (const p of listed.keys()) if (!diff.has(p)) problems.push(`files: ${p} is listed but did not change`);

if (problems.length) { console.log(problems.join("\n")); process.exit(1); }

// 9. The per-file diff, from git and never by hand. A file with more than MAX_LINES diff lines is listed without its lines.
const MAX_LINES = 800;
// Only a header follows a line feed with "diff --git ": git starts each line of a file with a sign, and \r or U+2028 ends no line of git's.
const chunks = gitWith(DIFF_CONF, ...DIFF, ...PATCH, `${base}...HEAD`).split(/(?<=\n)(?=diff --git )/).filter(Boolean).map(chunk => chunk.replace(/\n$/, "").split("\n"));
// A header quotes an odd path, so the path comes from the counts, which name the same files in the same order. A file that
// became a link has two patches under one header, and one row there. It gets one entry with the lines of both, in git's order: the page
// and the sync (shownLine) look a file up by its path and read one entry.
const patches = Map.groupBy(chunks, ls => ls[0]), headers = [...patches.keys()], paths = [...diff.keys()];
if (headers.length !== paths.length) cannot(`git names ${headers.length} files in the patch and ${paths.length} in the counts of ${base}...HEAD`);
const diffFiles = [...patches.values()].map((own, i) => {
  const path = paths[i];
  const lines = own.flatMap(ls => { const at = ls.findIndex(l => l.startsWith("@@")); return at < 0 ? [] : ls.slice(at); });
  const has = head => own.flat().some(l => l.startsWith(head)); // without a hunk every line is of the header
  if (!lines.length) return { path, note: has("Binary files") ? "binary" : has("new file mode") ? "added" : has("deleted file mode") ? "deleted" : "mode" };
  if (lines.length > MAX_LINES) return { path, omitted: lines.length };
  // Beside a patch with lines, one without them, for a binary file or an empty one: the page says on which side of the change that file is.
  const bare = own.find(ls => !ls.some(l => l.startsWith("@@")));
  let note = bare && (bare.some(l => l.startsWith("deleted file mode")) ? "was" : "now") + (bare.some(l => l.startsWith("Binary files")) ? "Binary" : "Empty");
  // One patch alone: a file that was emptied has the hunk of a deleted one, and an empty one that was filled that of an added one. The header names those two.
  // After its counts a hunk holds a line of the file, which can say anything.
  if (own.length === 1 && !has("deleted file mode") && !has("new file mode")) note = /^@@ -\S+ \+0,0 @@/.test(lines[0]) ? "nowEmpty" : /^@@ -0,0 /.test(lines[0]) ? "wasEmpty" : "";
  return { path, ...(note && { note }), lines };
});
const out = file.replace(/\.js$/, "") + ".diff.js";
try {
  fs.writeFileSync(`${out}.${process.pid}.tmp`, "window.HUB_DIFF = " + JSON.stringify({ head: head.slice(0, 7), base, files: diffFiles, code: guideCode }) + ";\n");
  fs.renameSync(`${out}.${process.pid}.tmp`, out);
} catch (e) { cannot(`the diff file ${out} cannot be written (${e.code || e.message})`); }
console.log("ok");
if (plain.length) console.log(`note: ${plain.length} text${plain.length > 1 ? "s hold" : " holds"} a Korean sentence that ends in the plain form ("-da"), where the template asks for the formal polite one ("-mnida"): ${plain.slice(0, 8).join("; ")}${plain.length > 8 ? `; and ${plain.length - 8} more` : ""}. Write each again in the polite form, unless it ends in words it quotes.`);
