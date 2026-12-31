"use strict";
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { execFileSync } = require("node:child_process");
function lab(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vera-rules-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  execFileSync("git", ["init", "-q", dir]);
  const file = name => path.join(dir, name);
  const call = (channel, op, ...args) => execFileSync(process.execPath, [path.join(__dirname, "..", channel, "skills/hub/scripts/allow.cjs"), op, dir, ...args]);
  const claude = file(".claude/settings.local.json"), codex = file(".codex/rules/vera-hub.rules");
  const read = () => ({ claude: fs.existsSync(claude) ? JSON.parse(fs.readFileSync(claude)).permissions : {},
    codex: fs.existsSync(codex) ? fs.readFileSync(codex, "utf8") : "" });
  return { file, claude, codex, call, read };
}
const rules = text => [...text.matchAll(/prefix_rule\(\n([\s\S]*?)\n\)/g)].map(m =>
  Object.fromEntries(m[1].trim().split("\n").map(line => { const [k, v] = line.trim().slice(0, -1).split(" = "); return [k, JSON.parse(v)]; })));
const match = (rule, argv) => rule.pattern.every((s, i) => Array.isArray(s) ? s.includes(argv[i]) : s === argv[i]);

for (const level of ["very-low", "low", "medium", "high"]) test(level + " changes rm alone, for both clients", t => {
  const { call, read } = lab(t);
  call("", "write", level);
  const stable = read();
  call("", "remove");
  call("canary", "write", level);
  const preview = read();
  for (const k of ["allow", "ask", "deny"]) {
    // The line a full check takes its turn with names the copy's own folder: tests/canary-check-turns.test.cjs holds that rule.
    const other = p => (p.claude[k] || []).filter(s => !s.startsWith("Bash(rm ") && !s.endsWith('/scripts/checkturn.cjs")'));
    assert.deepEqual(other(preview), other(stable), k);
  }
  assert.ok(preview.claude.allow?.some(s => s === "Bash" || s === "Bash(rm *)"));
  assert.ok(!preview.claude.ask?.some(s => s.startsWith("Bash(rm ")));
  const other = p => rules(p.codex).filter(r => r.pattern[0] !== "rm");
  assert.deepEqual(other(preview), other(stable));
  const rm = rules(preview.codex).filter(r => r.pattern[0] === "rm");
  for (const args of ["file", "-f /tmp/file", "-rf ../scratch", "-R $S/copy/.git", "-f -- $S/check.sh", "--recursive --force /tmp/check"]) {
    assert.deepEqual(rm.filter(r => match(r, ["rm", ...args.split(" ")])).map(r => r.decision), ["allow"], args);
  }
  for (const target of ["/", "..", ".", "*", "~", ".git", "./.git"]) {
    assert.ok(rm.some(r => r.decision === "forbidden" && match(r, ["rm", "-rf", target])), target);
  }
  assert.ok(!rm.some(r => match(r, ["bash", "-c", "node check.js && rm check.js"]) || match(r, ["rmdir", "temp"])));
  call("canary", "remove");
  call("canary", "check");
  assert.deepEqual(read(), { claude: {}, codex: "" });
});

test("the user's restrictions survive the write itself, a rewrite and cleanup", t => {
  const { call, read, claude, codex } = lab(t);
  for (const f of [claude, codex]) fs.mkdirSync(path.dirname(f), { recursive: true });
  const mine = { ask: ["Bash(rm *)"], deny: ["Bash(rm -rf *)"] };
  const custom = 'prefix_rule(pattern=["rm"],decision="forbidden")\n';
  fs.writeFileSync(claude, JSON.stringify({ permissions: mine }));
  fs.writeFileSync(codex, custom);
  for (const level of ["medium", "very-low"]) {
    call("canary", "write", level);
    const p = read();
    assert.ok(p.codex.includes(custom));
    assert.ok(p.claude.ask.includes(mine.ask[0]) && p.claude.deny.includes(mine.deny[0]));
  }
  call("canary", "remove");
  assert.deepEqual(read(), { claude: mine, codex: custom });
});

test("a user edit to the Codex file stops a rewrite or cleanup without erasing either side", t => {
  const { call, codex, read } = lab(t);
  call("canary", "write", "low");
  fs.appendFileSync(codex, 'prefix_rule(pattern=["rm"],decision="prompt")\n');
  const edited = read();
  for (const args of [["remove"], ["write", "medium"]]) {
    assert.throws(() => call("canary", ...args), /Codex rules changed/);
    assert.deepEqual(read(), edited);
  }
});

test("all workers and independent reviewers keep their scope and client safeguards", () => {
  const source = file => fs.readFileSync(path.join(__dirname, "../canary/skills/hub", file), "utf8");
  const launch = source("references/start.md");
  assert.match(launch, /At every level create the worktree/);
  assert.match(launch, /allow\.cjs write .*worker-start --spec-file/);
  assert.match(source("references/claude-app.md"), /At every level, run `allow\.cjs write/);
  assert.match(source("references/worker-spec.md"), /every expanded operand.*Never bypass a runtime prompt/);
  assert.match(source("references/review.md"), /temporary validation script.*Never remove the original/);
  assert.match(source("references/allow-list.md"), /outside its sandbox/);
});
