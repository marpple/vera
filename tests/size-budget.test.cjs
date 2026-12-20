"use strict";
// The hub reads SKILL.md whole again after every compaction, so the instruction text must not grow without a decision. This
// keeps true that SKILL.md and the largest reference stay under a number of bytes, no line is longer than a number of
// characters, and no more lines than a number are over 1,500 characters, all counted with \r removed. The numbers are
// ceilings (<=), not a ratchet, so a pull request that only cuts never edits one; one that adds text moves it to a
// reference, or raises the number here with the reason under "## What" of its body.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const hubDir = path.join(__dirname, "..", "skills", "hub");

const CEILING = {
  skillBytes: 62200,
  referenceBytes: 27700,
  lineChars: 4079,
  longLines: 18,
};
const LONG = 1500;
// SKILL.md was this many bytes in release 0.14.0, the size the ceiling is measured against.
const RELEASE_SKILL_BYTES = 62149;

// The text of a file with \r removed, so a checkout with CRLF line ends measures what one with LF does.
const textOf = (file) => fs.readFileSync(file, "utf8").replace(/\r/g, "");

// What the instruction text measures, for the hub folder at `dir` (SKILL.md and references/*.md).
function measure(dir) {
  const refDir = path.join(dir, "references");
  const refs = fs.readdirSync(refDir).filter((n) => n.endsWith(".md")).sort().map((n) => `references/${n}`);
  const m = { skillBytes: 0, referenceBytes: 0, largestReference: "", lineChars: 0, longestLine: "", longLines: [] };
  for (const name of ["SKILL.md", ...refs]) {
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
      `${m.longLines.map((l) => `skills/hub/${l}`).join(", ")}. ${OWN_BLOCK}, or ${RAISE}.`);
  }
  return problems;
}

const read = (file) => fs.readFileSync(file, "utf8");
// A copy of SKILL.md and the references in a temp folder, for the cases that must fail. The repo is never edited.
function withCopy(fn) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "size-budget-"));
  try {
    fs.mkdirSync(path.join(tmp, "references"));
    fs.copyFileSync(path.join(hubDir, "SKILL.md"), path.join(tmp, "SKILL.md"));
    for (const f of fs.readdirSync(path.join(hubDir, "references"))) fs.copyFileSync(path.join(hubDir, "references", f), path.join(tmp, "references", f));
    return fn(tmp);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

// Grows SKILL.md of a copy to exactly `bytes` with short filler lines.
function padSkillTo(dir, bytes) {
  const file = path.join(dir, "SKILL.md");
  let text = read(file);
  let remaining = bytes - Buffer.byteLength(text);
  assert.ok(remaining >= 0, `SKILL.md is already ${bytes - remaining} bytes, over the ${bytes} to pad to`);
  while (remaining > 0) {
    const n = Math.min(remaining, 80);
    text += "x".repeat(n - 1) + "\n";
    remaining -= n;
  }
  fs.writeFileSync(file, text);
}

const kinds = (problems) => problems.map((p) => p.kind);

test("the instruction text is within its ceilings, and measuring it ignores \\r", () => {
  assert.deepStrictEqual(check(hubDir).map((p) => p.message), [], "SKILL.md and the references are within their ceilings");
  const m = measure(hubDir);
  assert.strictEqual(m.skillBytes, Buffer.byteLength(read(path.join(hubDir, "SKILL.md")).replace(/\r/g, "")));
  assert.ok(m.referenceBytes > 0 && m.lineChars > 0 && m.longLines.length > 0, "it measures the references and the lines");
});

test("a file at its ceiling passes, and a pull request that only cuts never edits a number", () => {
  withCopy((dir) => {
    padSkillTo(dir, CEILING.skillBytes);
    assert.deepStrictEqual(check(dir), [], "SKILL.md at exactly its ceiling passes");
    fs.appendFileSync(path.join(dir, "SKILL.md"), "x\n");
    assert.deepStrictEqual(kinds(check(dir)), ["skill"], "one byte over fails");
  });
  withCopy((dir) => {
    const file = path.join(dir, "SKILL.md");
    const lines = read(file).split("\n");
    fs.writeFileSync(file, lines.slice(0, Math.floor(lines.length / 2)).join("\n") + "\n");
    fs.writeFileSync(path.join(dir, "references", "worker-spec.md"), "short\n");
    assert.deepStrictEqual(check(dir), [], "a copy with text cut out passes without a number changed");
  });
});

test("800 bytes added to SKILL.md at its release size fails, and the message says to move text or raise the number", () => {
  withCopy((dir) => {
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

test("the largest reference over its ceiling fails with the same two ways out", () => {
  withCopy((dir) => {
    const file = path.join(dir, "references", "worker-spec.md");
    const size = Buffer.byteLength(read(file));
    assert.ok(size <= CEILING.referenceBytes, "worker-spec.md starts within its ceiling");
    fs.appendFileSync(file, "a".repeat(CEILING.referenceBytes - size + 1) + "\n");
    const problems = check(dir);
    assert.deepStrictEqual(kinds(problems), ["reference"]);
    assert.match(problems[0].message, /references\/worker-spec\.md/);
    assert.match(problems[0].message, /[Mm]ove text/);
    assert.match(problems[0].message, /raise the number in tests\/size-budget\.test\.cjs in the same pull request and say why under ## What/);
  });
});

test("a longest line made longer fails, and the message says a new sentence can go in a paragraph or bullet of its own", () => {
  withCopy((dir) => {
    const file = path.join(dir, "references", "worker-spec.md");
    const lines = read(file).split("\n");
    const i = lines.findIndex((l) => [...l].length === CEILING.lineChars);
    assert.ok(i >= 0, "a line holds the longest-line ceiling exactly");
    assert.deepStrictEqual(check(dir), [], "the longest line at its ceiling passes");
    lines[i] += "a";
    fs.writeFileSync(file, lines.join("\n"));
    const problems = check(dir);
    assert.deepStrictEqual(kinds(problems), ["line"]);
    assert.match(problems[0].message, /a new sentence can go in a paragraph or bullet of its own/i);
  });
});

test("one more line over 1,500 characters fails, and the message says a new sentence can go in a paragraph or bullet of its own", () => {
  withCopy((dir) => {
    fs.appendFileSync(path.join(dir, "SKILL.md"), "a".repeat(LONG) + "\n");
    assert.deepStrictEqual(check(dir), [], "a line of exactly 1,500 characters is not over");
  });
  withCopy((dir) => {
    fs.appendFileSync(path.join(dir, "SKILL.md"), "a".repeat(LONG + 1) + "\n");
    const problems = check(dir);
    assert.deepStrictEqual(kinds(problems), ["longLines"]);
    assert.match(problems[0].message, /a new sentence can go in a paragraph or bullet of its own/i);
    assert.match(problems[0].message, /SKILL\.md:\d+/, "it names the lines that are over");
  });
});

test("a line is counted in characters, not bytes", () => {
  withCopy((dir) => {
    fs.appendFileSync(path.join(dir, "references", "start.md"), "é".repeat(LONG) + "\n");
    assert.deepStrictEqual(check(dir), [], "1,500 two-byte characters are 1,500 characters");
  });
});

test("CRLF line ends measure the same as LF", () => {
  withCopy((dir) => {
    padSkillTo(dir, CEILING.skillBytes);
    const lf = measure(dir);
    const files = [path.join(dir, "SKILL.md"), ...fs.readdirSync(path.join(dir, "references")).map((f) => path.join(dir, "references", f))];
    for (const f of files) fs.writeFileSync(f, read(f).replace(/\n/g, "\r\n"));
    assert.ok(read(files[0]).includes("\r\n"), "the copy has CRLF line ends");
    assert.deepStrictEqual(measure(dir), lf, "the numbers are the same as with LF");
    assert.deepStrictEqual(check(dir), [], "SKILL.md at its LF ceiling still passes with CRLF");
  });
});
