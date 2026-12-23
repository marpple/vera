// README.md tells an Orca user, in English, how to install, run, update, and remove the skills, and a maintainer how to release.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const readme = () => fs.readFileSync(path.join(ROOT, "README.md"), "utf8");
const HANGUL = /[ᄀ-ᇿ㄰-㆏가-힯]/;

const INSTALL = [
  "claude plugin marketplace add marpple/vera",
  "claude plugin install vera@mco",
  "/plugin marketplace add marpple/vera",
  "/plugin install vera@mco",
  "codex plugin marketplace add marpple/vera",
  "codex plugin add vera@mco",
  "npx skills add marpple/vera --skill hub"
];

const RUN_UPDATE_REMOVE = [
  "/vera:hub",
  "$vera:hub",
  "claude plugin marketplace update mco",
  "claude plugin update vera@mco",
  "**Enable auto-update**",
  "/reload-plugins",
  "Codex has no auto-update",
  "codex plugin marketplace upgrade mco",
  "npx skills update hub",
  "claude plugin uninstall vera@mco",
  "claude plugin marketplace remove mco",
  "codex plugin remove vera@mco",
  "codex plugin marketplace remove mco",
  "npx skills remove hub"
];

test("README contains each install command", () => {
  const text = readme();
  for (const cmd of INSTALL) assert.ok(text.includes(cmd), `missing install command: ${cmd}`);
});

test("README is titled Vera and gives the invoke, update, and uninstall commands", () => {
  const text = readme();
  assert.match(text, /^# Vera$/m);
  for (const cmd of RUN_UPDATE_REMOVE) assert.ok(text.includes(cmd), `missing command: ${cmd}`);
});

test("README tells a user of the deprecated ddevkim/vera marketplace how to remove it", () => {
  const text = readme();
  const start = text.indexOf("\n### Moving from ddevkim/vera\n");
  assert.ok(start > 0, "README has no Moving from ddevkim/vera section");
  // The section ends at the next heading of either level: it is the last one under "## hub".
  const rest = text.slice(start + 1);
  const end = rest.search(/\n#{2,3} /);
  const section = end < 0 ? rest : rest.slice(0, end);
  for (const cmd of [
    "claude plugin uninstall vera@vera",
    "claude plugin marketplace remove vera",
    "codex plugin remove vera@vera",
    "codex plugin marketplace remove vera",
    "npx skills remove hub"
  ]) {
    assert.ok(section.includes(cmd), `Moving section does not give: ${cmd}`);
  }
  assert.match(section, /deprecated/);
});

test("every relative link and image path in README exists", () => {
  const text = readme();
  const targets = [...text.matchAll(/!?\[[^\]]*\]\(([^)\s]+)\)/g)].map(m => m[1])
    .filter(t => !/^[a-z]+:/i.test(t) && !t.startsWith("#"));
  assert.ok(targets.length > 0, "README has no relative links");
  for (const t of targets) {
    const file = t.split("#")[0];
    assert.ok(fs.existsSync(path.join(ROOT, file)), `broken link: ${t}`);
  }
});

// The anchors GitHub gives README's headings: lower case, punctuation other than - and _ dropped, each space a hyphen,
// and -1, -2 on a repeat. Lines inside code fences are not headings.
function anchors(md) {
  const out = new Set();
  const seen = new Map();
  let fence = false;
  for (const line of md.split("\n")) {
    if (/^\s*```/.test(line)) { fence = !fence; continue; }
    const m = !fence && line.match(/^#{1,6} +(.+?) *$/);
    if (!m) continue;
    const slug = m[1].toLowerCase().replace(/[^\p{L}\p{N} _-]/gu, "").replace(/ /g, "-");
    const n = seen.get(slug) || 0;
    seen.set(slug, n + 1);
    out.add(n ? `${slug}-${n}` : slug);
  }
  return out;
}

test("every #anchor into README, from README and from the other docs, names a heading", () => {
  const text = readme();
  const names = anchors(text);
  const links = [...text.matchAll(/\]\(#([^)\s]+)\)/g)].map(m => ["README.md", m[1]]);
  for (const doc of ["CONTRIBUTING.md", "SECURITY.md"]) {
    const other = fs.readFileSync(path.join(ROOT, doc), "utf8");
    links.push(...[...other.matchAll(/\]\(README\.md#([^)\s]+)\)/g)].map(m => [doc, m[1]]));
  }
  assert.ok(links.length > 0, "no anchor links found");
  for (const [doc, a] of links) assert.ok(names.has(a), `${doc} links to README.md#${a}, which no heading has`);
});

test("README shows the dashboard screenshot", () => {
  assert.match(readme(), /!\[[^\]]*\]\(docs\/dashboard\.png\)/);
});

test("README contains no Hangul", () => {
  const line = readme().split("\n").find(l => HANGUL.test(l));
  assert.strictEqual(line, undefined, `Hangul in README: ${line}`);
});

test("LICENSE exists and README links it", () => {
  assert.ok(fs.existsSync(path.join(ROOT, "LICENSE")), "LICENSE missing");
  assert.match(readme(), /\]\(LICENSE\)/, "README does not link LICENSE");
});

test("README names the four autonomy levels and that the walkthrough page follows lang", () => {
  const text = readme();
  for (const level of ["Very low", "Low", "Medium", "High"]) assert.match(text, new RegExp(`\\*\\*${level}\\*\\*`));
  assert.match(text, /walkthrough page[^.\n]*`lang`|`lang`[^.\n]*walkthrough page/);
});

test("README tells a maintainer how to release: the version file, the PR title, the tag, and the per-scope update", () => {
  const text = readme();
  const start = text.indexOf("\n## Releasing\n");
  assert.ok(start > 0, "README has no Releasing section");
  const section = text.slice(start, text.indexOf("\n## ", start + 1));
  for (const needle of [".claude-plugin/plugin.json", "skills/hub/VERSION", "`Release X.Y.Z`", "--scope user", "--scope project", "CODEX_HOME", "gh release create vX.Y.Z"]) {
    assert.ok(section.includes(needle), `Releasing section does not mention ${needle}`);
  }
});

// CONTRIBUTING.md and .github/rulesets/main.json merge on the two checks with no approval; the release steps say the same.
test("README's release steps ask for the checks and no approval, as the ruleset on record does", () => {
  const text = readme();
  const start = text.indexOf("\n## Releasing\n");
  assert.ok(start > 0, "README has no Releasing section");
  const section = text.slice(start, text.indexOf("\n## ", start + 1));
  assert.doesNotMatch(section, /reviewer has approved/);
  for (const check of ["`test (18)`", "`test (26)`", "`sandbox`"]) assert.ok(section.includes(check), `Releasing section does not name ${check}`);
  assert.ok(section.includes("run a real hub from the release branch in the sandbox repo"), "Releasing section does not ask for a sandbox run of the release");
  assert.match(section, /An approval is not required/);
});

// A hub that starts or resumes says when a newer Vera is out (skills/hub/scripts/latest.cjs); the README says so, how to
// turn it off, how a team turns Claude Code's auto-update on for everyone, and what to do after an update with a hub open.
test("README's Update section describes the hub's update notice, its opt-out, the team setting, and the re-invocation", () => {
  const text = readme();
  const start = text.indexOf("\n### Update\n");
  assert.ok(start > 0, "README has no Update section");
  const section = text.slice(start, text.indexOf("\n### ", start + 1));
  for (const needle of ["`update:`", "VERA_UPDATE_CHECK=0", "extraKnownMarketplaces", "\"autoUpdate\": true", ".claude/settings.json", "invoke the hub again (`/vera:hub`, or `$vera:hub` in Codex)"]) {
    assert.ok(section.includes(needle), `Update section does not mention ${needle}`);
  }
});

// Plannotator is optional: the README says what it adds at the spec confirmation, outside the prerequisites, and the
// preflight neither checks for it nor asks for it.
test("README names Plannotator as optional, outside the prerequisites, and preflight.cjs does not check it", () => {
  const text = readme();
  const start = text.indexOf("\n### Prerequisites\n");
  assert.ok(start > 0, "README has no Prerequisites section");
  const section = text.slice(start, text.indexOf("\n### ", start + 1));
  const list = section.split("\n").filter((l) => l.startsWith("- "));
  assert.ok(list.length >= 4 && list.every((l) => !/plannotator/i.test(l)), "Plannotator is not in the prerequisites list");
  assert.match(section, /\nOptional: with \[Plannotator\]\(https:\/\/github\.com\/backnotprop\/plannotator\) installed, the hub opens the spec it wrote in Plannotator's page when it asks you to confirm it[^\n]*Without Plannotator you confirm the spec from its summary in the chat, and nothing else changes\./);
  const preflight = fs.readFileSync(path.join(__dirname, "..", "skills", "hub", "scripts", "preflight.cjs"), "utf8");
  assert.doesNotMatch(preflight, /plannotator/i);
});

// The text of one "### " section of README, up to the next heading of either level.
function section(text, heading) {
  const start = text.indexOf(`\n### ${heading}\n`);
  assert.ok(start > 0, `README has no ${heading} section`);
  const rest = text.slice(start + 1);
  const end = rest.slice(1).search(/\n#{2,3} /);
  return end < 0 ? rest : rest.slice(0, end + 1);
}

// What a hub does not support, before the reader installs it. The preflight does not check the system yet, so the
// section says what is not supported and never that the check refuses it.
test("README says what a hub does not support", () => {
  const text = readme();
  const notes = section(text, "Not supported");
  for (const [name, re] of [
    ["Windows", /Windows/],
    ["a repo whose remote is not on GitHub", /remote is not on GitHub/],
    ["a terminal with neither Orca nor the Claude desktop app", /neither Orca nor the Claude desktop app/],
    ["Codex workers on the Claude desktop app", /Codex workers in the Claude desktop app/]
  ]) assert.match(notes, re, `Not supported section does not name ${name}`);
  const moved = "the check does not look at the system";
  assert.ok(notes.includes(moved), "Not supported section does not say that the check does not look at the system");
  assert.strictEqual(text.split(moved).length, 2, "the sentence about the system is in README more than once");
  assert.doesNotMatch(notes, /refus|reject/i, "Not supported section says the check refuses something");
  assert.doesNotMatch(notes, /(check|preflight)[^.]*(stop|fail|block)/i, "Not supported section ties the check to a stop");
});

// One line per case, each restating the skill. A stale dashboard is restarted with sync.cjs --stop and a start as on a
// resume, never by ending a process: a pattern matches the sync of every hub on the machine (skills/hub/SKILL.md).
test("README says what to do when a hub is stuck, and restarts the sync without ending a process", () => {
  const stuck = section(readme(), "When something is stuck");
  const lines = stuck.split("\n").filter((l) => l.startsWith("- "));
  assert.strictEqual(lines.length, 7, "When something is stuck section does not have one line for each of seven cases");
  for (const needle of ["`missing:`", "inside the sandbox", "hub not updated", "**Open session**", "`/reload-plugins`", "`report.md`"]) {
    assert.ok(stuck.includes(needle), `When something is stuck section does not mention ${needle}`);
  }
  const one = (needle) => {
    const found = lines.filter((l) => l.includes(needle));
    assert.strictEqual(found.length, 1, `no single line mentions ${needle}`);
    return found[0];
  };
  // The banner gives two reasons (skills/hub/templates/dashboard.html), and a Codex user invokes the hub as $vera:hub.
  assert.match(one("hub not updated"), /asking you something[^.]*busy with other work/, "the hub not updated line does not give both reasons");
  assert.ok(one("`/reload-plugins`").includes("`$vera:hub`"), "the update line does not say how Codex invokes the hub");
  const sync = lines.filter((l) => l.includes("sync.cjs"));
  assert.strictEqual(sync.length, 1, "no single line about restarting the sync");
  assert.ok(sync[0].includes("`node <hub>/sync.cjs --stop`"), "the sync line does not stop the sync with sync.cjs --stop");
  assert.match(sync[0], /as it does on a resume/, "the sync line does not start the sync as Resume does");
  assert.match(sync[0], /`<hub>` is the hub folder/, "the sync line does not say what <hub> is");
  assert.doesNotMatch(stuck, /\b(p?kill|killall)\b/i, "When something is stuck section ends a process");
});

// What a run costs, counted in sessions, right after "When a hub is worth it". It restates the skill: one worker session
// per PR (SKILL.md), one reviewer per review round (references/review.md), the re-read after a compaction (SKILL.md,
// "After a compaction"). Nothing has been measured, so it names no figure: no digit and no currency sign.
test("README says what a hub run costs in sessions and names no price", () => {
  const text = readme();
  const cost = section(text, "What a hub run costs");
  const worth = section(text, "When a hub is worth it");
  const next = text.slice(text.indexOf(worth) + worth.length);
  assert.ok(next.startsWith("\n### What a hub run costs\n"), "What a hub run costs does not follow When a hub is worth it");
  for (const [name, re] of [
    ["your own session", /[Yy]our own session/],
    ["one hub session", /[Oo]ne hub session/],
    ["that a hub resumed in a new session is another one", /resume[^.]*new session[^.]*another/],
    ["one hub per stage", /one hub per stage/],
    ["one worker session per PR", /[Oo]ne worker session per PR/],
    ["one reviewer per review round", /[Oo]ne reviewer per review round/],
    ["the re-read after every compaction", /reads its instructions again after every compaction/],
    ["that the command is for the plugin install", /installed as a Claude Code plugin/],
    ["what the command shows", /`claude plugin details vera@mco` shows the size of the skill's own instructions/],
    ["where a session's size and tokens show", /`claude plugin details vera@mco`[^.]*\n?[^.]*`\/context`/],
    ["that one small PR is all overhead", /one small PR[^.]*overhead/]
  ]) assert.match(cost, re, `What a hub run costs section does not say ${name}`);
  assert.doesNotMatch(cost, /[$€£¥₩]|\b(USD|EUR|dollars?|cents?)\b/i, "What a hub run costs section names a price");
  assert.doesNotMatch(cost, /\d/, "What a hub run costs section names a figure");
});

// The Update section invokes the hub as "Start a hub" does: /vera:hub in Claude Code, $vera:hub in Codex.
test("README's Update section tells how to invoke the hub again, as $vera:hub in Codex", () => {
  const update = section(readme(), "Update");
  const line = update.split("\n").find((l) => l.includes("`/reload-plugins`") && /invoke/.test(l));
  assert.ok(line, "Update section has no line that says to invoke the hub after /reload-plugins");
  assert.ok(line.includes("`/vera:hub`"), "the Update section's invoke line does not say how Claude Code invokes the hub");
  assert.ok(line.includes("`$vera:hub` in Codex"), "the Update section's invoke line does not say how Codex invokes the hub");
});
