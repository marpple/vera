"use strict";
// The hub reads SKILL.md whole again after every compaction, so the instruction text must not grow without a decision. This
// keeps true that SKILL.md and the largest reference stay under a number of bytes, no line is longer than a number of
// characters, and no more lines than a number are over 1,500 characters, all counted with \r removed. The numbers are
// ceilings (<=), not a ratchet, so a pull request that only cuts never edits one; one that adds text moves it to a
// reference, or raises the number here with the reason under "## What" of its body.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const hubDir = path.join(__dirname, "..", "skills", "hub");

const CEILING = {
  skillBytes: 67693,
  referenceBytes: 49379,
  lineChars: 3675,
  longLines: 18,
};
const LONG = 1500;
// SKILL.md was this many bytes when every Canary experiment was promoted, the size the ceiling is measured against. The 800-byte case below starts
// from it, so it moves together with CEILING.skillBytes: the case needs the ceiling under this number plus 800.
const RELEASE_SKILL_BYTES = 67432;

// The text of a file with \r removed, so a checkout with CRLF line ends measures what one with LF does.
const textOf = (file) => fs.readFileSync(file, "utf8").replace(/\r/g, "");
const refNames = (dir) => fs.readdirSync(path.join(dir, "references"), { withFileTypes: true })
  .filter((e) => e.isFile() && e.name.endsWith(".md")).map((e) => e.name).sort();

// What the instruction text measures, for the hub folder at `dir` (SKILL.md and references/*.md).
function measure(dir) {
  const m = { skillBytes: 0, referenceBytes: 0, largestReference: "", lineChars: 0, longestLine: "", longLines: [] };
  for (const name of ["SKILL.md", ...refNames(dir).map((n) => `references/${n}`)]) {
    const text = textOf(path.join(dir, name));
    const bytes = Buffer.byteLength(text);
    if (name === "SKILL.md") m.skillBytes = bytes;
    else if (bytes > m.referenceBytes) Object.assign(m, { referenceBytes: bytes, largestReference: name });
    text.split("\n").forEach((line, i) => {
      const chars = [...line].length;
      if (chars > m.lineChars) Object.assign(m, { lineChars: chars, longestLine: `${name}:${i + 1}` });
      if (chars > LONG) m.longLines.push(`${name}:${i + 1} (${chars})`);
    });
  }
  return m;
}

const RAISE = "raise the number in tests/size-budget.test.cjs in the same pull request and say why under ## What";
const OWN_BLOCK = "A new sentence can go in a paragraph or bullet of its own, in place of the end of a long line";

// The problems of one hub folder, each with a message that says what to do. An empty list is a pass.
function check(dir, ceiling = CEILING) {
  const m = measure(dir);
  const problems = [];
  const add = (kind, message) => problems.push({ kind, message });
  if (m.skillBytes > ceiling.skillBytes) {
    add("skill", `skills/hub/SKILL.md is ${m.skillBytes} bytes, ${m.skillBytes - ceiling.skillBytes} over its ceiling of ${ceiling.skillBytes}. ` +
      `Move text to a reference under skills/hub/references/ and leave a sentence that sends the hub there, or ${RAISE}.`);
  }
  if (m.referenceBytes > ceiling.referenceBytes) {
    add("reference", `skills/hub/${m.largestReference} is ${m.referenceBytes} bytes, ${m.referenceBytes - ceiling.referenceBytes} over the ceiling of ${ceiling.referenceBytes} for a reference. ` +
      `Move text out of it to another reference, or ${RAISE}.`);
  }
  if (m.lineChars > ceiling.lineChars) {
    add("line", `The longest line, skills/hub/${m.longestLine}, is ${m.lineChars} characters, ${m.lineChars - ceiling.lineChars} over its ceiling of ${ceiling.lineChars}. ` +
      `${OWN_BLOCK}, or ${RAISE}.`);
  }
  if (m.longLines.length > ceiling.longLines) {
    add("longLines", `${m.longLines.length} lines are over 1,500 characters, ${m.longLines.length - ceiling.longLines} more than the ceiling of ${ceiling.longLines}: ` +
      `${m.longLines.map((l) => `skills/hub/${l}`).join(", ")}. git diff shows which one your change added. ${OWN_BLOCK}, or ${RAISE}.`);
  }
  return problems;
}

// Copies of a hub folder in a temp folder, for the cases that must fail. The repo is never edited.
function copyOf(src) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "size-budget-"));
  fs.mkdirSync(path.join(dir, "references"));
  fs.copyFileSync(path.join(src, "SKILL.md"), path.join(dir, "SKILL.md"));
  for (const n of refNames(src)) fs.copyFileSync(path.join(src, "references", n), path.join(dir, "references", n));
  return dir;
}
function withCopy(src, fn) {
  const dir = copyOf(src);
  try { return fn(dir); } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

// Exactly `bytes` of short filler lines.
const fill = (bytes) => { let out = ""; for (let r = bytes; r > 0; r -= 80) out += "x".repeat(Math.min(r, 80) - 1) + "\n"; return out; };
// Grows SKILL.md of a copy to `bytes` with filler lines, and leaves it alone when it is already that large.
function padSkillTo(dir, bytes) {
  const file = path.join(dir, "SKILL.md");
  const text = textOf(file);
  fs.writeFileSync(file, text + fill(bytes - Buffer.byteLength(text)));
}
const smallestReference = (dir) => refNames(dir).map((n) => [`references/${n}`, fs.statSync(path.join(dir, "references", n)).size]).sort((a, b) => a[1] - b[1])[0][0];
const kinds = (problems) => problems.map((p) => p.kind);

// The same cases run on three trees: the repo's, one that a pull request that only cuts leaves (the longest line cut, one
// long line split, a folder under references/), and one with CRLF line ends. Each case builds its failure from the tree it
// is given, never from today's numbers, so none goes red for a reason that is not size.
function editLine(dir, where, fn) {
  const [, name, n] = where.match(/^(.+):(\d+)/);
  const file = path.join(dir, name);
  const lines = textOf(file).split("\n");
  lines[n - 1] = fn(lines[n - 1]);
  fs.writeFileSync(file, lines.join("\n"));
}
const trees = [];
function cutTree() {
  const dir = copyOf(hubDir), before = measure(dir);
  trees.push(dir);
  editLine(dir, before.longestLine, (l) => l.slice(0, 1000));
  editLine(dir, before.longLines.find((l) => !l.startsWith(before.longestLine + " ")), (l) => l.replace(/(.{1,1000})(?: +|$)/g, "$1\n").replace(/\n$/, ""));
  fs.mkdirSync(path.join(dir, "references", "extra"));
  const after = measure(dir);
  assert.ok(after.lineChars < before.lineChars && after.longLines.length < before.longLines.length, "the cut tree has a shorter longest line and fewer long lines");
  return dir;
}
function crlfTree() {
  const dir = copyOf(hubDir);
  trees.push(dir);
  for (const f of ["SKILL.md", ...refNames(dir).map((n) => `references/${n}`)]) fs.writeFileSync(path.join(dir, f), textOf(path.join(dir, f)).replace(/\n/g, "\r\n"));
  return dir;
}

function cases(prefix, src) {
  test(prefix + "the instruction text is within its ceilings, and measuring it ignores \\r", () => {
    assert.deepStrictEqual(check(src).map((p) => p.message), [], "SKILL.md and the references are within their ceilings");
    const m = measure(src);
    assert.strictEqual(m.skillBytes, Buffer.byteLength(textOf(path.join(src, "SKILL.md"))));
    assert.ok(m.referenceBytes > 0 && m.lineChars > 0, "it measures the references and the lines");
  });

  test(prefix + "a file at its ceiling passes, and a pull request that only cuts never edits a number", () => {
    withCopy(src, (dir) => {
      padSkillTo(dir, CEILING.skillBytes);
      assert.strictEqual(measure(dir).skillBytes, CEILING.skillBytes);
      assert.deepStrictEqual(check(dir), [], "SKILL.md at exactly its ceiling passes");
      fs.appendFileSync(path.join(dir, "SKILL.md"), "x\n");
      assert.deepStrictEqual(kinds(check(dir)), ["skill"], "one byte over fails");
    });
    withCopy(src, (dir) => {
      const file = path.join(dir, "SKILL.md");
      const lines = textOf(file).split("\n");
      fs.writeFileSync(file, lines.slice(0, Math.floor(lines.length / 2)).join("\n") + "\n");
      fs.writeFileSync(path.join(dir, measure(dir).largestReference), "short\n");
      assert.deepStrictEqual(check(dir), [], "a copy with text cut out passes without a number changed");
    });
  });

  test(prefix + "800 bytes added to SKILL.md at its release size fails, and the message says to move text or raise the number", () => {
    assert.ok(CEILING.skillBytes < RELEASE_SKILL_BYTES + 800, "this case needs the SKILL.md ceiling under RELEASE_SKILL_BYTES + 800: change RELEASE_SKILL_BYTES together with the ceiling");
    withCopy(src, (dir) => {
      padSkillTo(dir, RELEASE_SKILL_BYTES);
      assert.deepStrictEqual(check(dir), [], "SKILL.md at its release size passes");
      fs.appendFileSync(path.join(dir, "SKILL.md"), "a".repeat(799) + "\n"); // an 800-byte paragraph
      const problems = check(dir);
      assert.deepStrictEqual(kinds(problems), ["skill"]);
      assert.match(problems[0].message, /SKILL\.md/);
      assert.match(problems[0].message, /[Mm]ove text to a reference/);
      assert.match(problems[0].message, /raise the number in tests\/size-budget\.test\.cjs in the same pull request and say why under ## What/);
    });
  });

  test(prefix + "the largest reference over its ceiling fails with the same two ways out", () => {
    withCopy(src, (dir) => {
      const { largestReference, referenceBytes } = measure(dir);
      fs.appendFileSync(path.join(dir, largestReference), fill(CEILING.referenceBytes - referenceBytes + 1));
      const problems = check(dir);
      assert.deepStrictEqual(kinds(problems), ["reference"]);
      assert.ok(problems[0].message.includes(largestReference), "it names the reference");
      assert.match(problems[0].message, /[Mm]ove text/);
      assert.match(problems[0].message, /raise the number in tests\/size-budget\.test\.cjs in the same pull request and say why under ## What/);
    });
  });

  test(prefix + "a line longer than the longest-line ceiling fails, and the message says a new sentence can go in a paragraph or bullet of its own", () => {
    withCopy(src, (dir) => {
      fs.appendFileSync(path.join(dir, smallestReference(dir)), "a".repeat(CEILING.lineChars) + "\n");
      assert.ok(!kinds(check(dir)).includes("line"), "a line of exactly the ceiling passes");
      fs.appendFileSync(path.join(dir, smallestReference(dir)), "a".repeat(CEILING.lineChars + 1) + "\n");
      const problem = check(dir).find((p) => p.kind === "line");
      assert.ok(problem, "a line one character over fails");
      assert.match(problem.message, /a new sentence can go in a paragraph or bullet of its own/i);
    });
  });

  test(prefix + "one more line over 1,500 characters fails, and the message says a new sentence can go in a paragraph or bullet of its own", () => {
    withCopy(src, (dir) => {
      const before = measure(dir).longLines.length;
      fs.appendFileSync(path.join(dir, smallestReference(dir)), "a".repeat(LONG) + "\n");
      assert.strictEqual(measure(dir).longLines.length, before, "a line of exactly 1,500 characters is not over");
    });
    withCopy(src, (dir) => {
      const name = smallestReference(dir);
      fs.appendFileSync(path.join(dir, name), ("a".repeat(LONG + 1) + "\n").repeat(CEILING.longLines - measure(dir).longLines.length + 1));
      const problem = check(dir).find((p) => p.kind === "longLines");
      assert.ok(problem, "one more long line than the ceiling fails");
      assert.match(problem.message, /a new sentence can go in a paragraph or bullet of its own/i);
      assert.ok(problem.message.includes(`${name}:`), "it names the lines that are over");
      assert.match(problem.message, /git diff/);
    });
  });

  test(prefix + "a line is counted in characters, not bytes", () => {
    withCopy(src, (dir) => {
      const before = measure(dir).longLines.length;
      fs.appendFileSync(path.join(dir, smallestReference(dir)), "é".repeat(LONG) + "\n");
      assert.strictEqual(measure(dir).longLines.length, before, "1,500 two-byte characters are 1,500 characters");
    });
  });

  test(prefix + "CRLF line ends measure the same as LF", () => {
    withCopy(src, (dir) => {
      padSkillTo(dir, CEILING.skillBytes);
      const lf = measure(dir);
      const files = ["SKILL.md", ...refNames(dir).map((n) => `references/${n}`)].map((f) => path.join(dir, f));
      for (const f of files) fs.writeFileSync(f, textOf(f).replace(/\n/g, "\r\n"));
      assert.ok(fs.readFileSync(files[0], "utf8").includes("\r\n"), "the copy has CRLF line ends");
      assert.deepStrictEqual(measure(dir), lf, "the numbers are the same as with LF");
      assert.deepStrictEqual(check(dir), [], "SKILL.md at its LF ceiling still passes with CRLF");
    });
  });
}
cases("", hubDir);
cases("on a tree that only cuts: ", cutTree());
cases("on a tree with CRLF line ends: ", crlfTree());
test.after(() => trees.forEach((d) => fs.rmSync(d, { recursive: true, force: true })));
