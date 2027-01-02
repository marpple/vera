// README.md tells an Orca user, in English, how to install, run, update, and remove the skills, and a maintainer how to release.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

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

// An existing install stays on its copy until the version changes; a new one gets the plugin from main as it stands (#732).
test("README and CONTRIBUTING tell what a merge reaches: no existing install, and a new one", () => {
  const releasing = readme().split("\n## Releasing\n")[1].split("\n## ")[0], merge = fs.readFileSync(path.join(ROOT, "CONTRIBUTING.md"), "utf8").split("\n## 6. Merge\n")[1].split("\n## ")[0];
  for (const [name, text] of [["README.md", releasing], ["CONTRIBUTING.md", merge]]) {
    assert.doesNotMatch(text, /anyone's install/, `${name} says that a merge reaches nobody's install`);
    assert.match(text, /does not reach an existing install/, `${name} does not say what an existing install gets`);
    assert.match(text, /A new install between two releases gets the plugin from `main` as it stands/, `${name} does not say what a new install gets`);
  }
  assert.match(releasing, /That was seen for Canary on Codex\. For Stable and for Claude Code it follows from the marketplace entry and was not tested\./, "README.md claims more than what was seen");
  assert.ok(releasing.includes("gather the merged changes of a channel into one release"), "README.md keeps the advice to gather changes");
});

// CONTRIBUTING.md and .github/rulesets/main.json merge on the two checks with no approval; the release steps say the same, and
// name the full check, which GitHub does not see (AGENTS.md, "The full check runs once").
test("README's release steps ask for the checks and no approval, as the ruleset on record does", () => {
  const text = readme();
  const start = text.indexOf("\n## Releasing\n");
  assert.ok(start > 0, "README has no Releasing section");
  const section = text.slice(start, text.indexOf("\n## ", start + 1));
  assert.doesNotMatch(section, /reviewer has approved/);
  for (const check of ["`test`", "`sandbox`", "the full check"]) assert.ok(section.includes(check), `Releasing section does not name ${check}`);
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
  assert.match(section, /\nOptional: with \[Plannotator\]\(https:\/\/github\.com\/backnotprop\/plannotator\) installed, the hub asks once, at its start, whether to open everything that needs your approval there[^\n]*Without Plannotator, or when you choose the chat, you approve in the chat or, while the live sync runs, with the buttons on the dashboard and the walkthrough page\./);
  const preflight = fs.readFileSync(path.join(__dirname, "..", "skills", "hub", "scripts", "preflight.cjs"), "utf8");
  assert.doesNotMatch(preflight, /plannotator/i);
});

// The minimum git is the one preflight.cjs refuses below, as tests/agents-md.test.cjs keeps it for Node.
test("README names the minimum git that preflight.cjs enforces", () => {
  const named = section(readme(), "Prerequisites").match(/^- `git` (\d+\.\d+) or newer$/m);
  assert.ok(named, "the prerequisites name the minimum git");
  const preflight = fs.readFileSync(path.join(__dirname, "..", "skills", "hub", "scripts", "preflight.cjs"), "utf8");
  assert.ok(preflight.includes(`MIN_GIT = "${named[1]}"`), `preflight.cjs refuses a git older than ${named[1]}`);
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
  assert.strictEqual(lines.length, 10, "When something is stuck section does not have one line for each of ten cases");
  // The hub closes itself after the last merge: nobody who reads only the page would know that its session still has work.
  assert.ok(lines.some((l) => l.startsWith("- **Every pull request is merged.** ") && l.includes("keep its session open until its final report") && l.includes("invoke the hub again: it finishes the close")));
  for (const needle of ["`missing:`", "inside the sandbox", "hub not updated", "`ghUser`", "**Open session**", "`/reload-plugins`", "`report.md`", "`node <skill folder>/scripts/prune.cjs <hub>`"]) {
    assert.ok(stuck.includes(needle), `When something is stuck section does not mention ${needle}`);
  }
  const one = (needle) => {
    const found = lines.filter((l) => l.includes(needle));
    assert.strictEqual(found.length, 1, `no single line mentions ${needle}`);
    return found[0];
  };
  // The dashboard gives two reasons, under the header's count (skills/hub/templates/dashboard.html), and a Codex user invokes the hub as $vera:hub.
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
    ["the re-read after every compaction", /has to read its instructions again after every compaction/],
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

// The High cell of the permission-prompt row may say "refused" only of what a rule allow.cjs writes at high refuses.
// Each thing it lists stands here with commands those rules must refuse, so a new claim fails until a rule backs it.
const HIGH_REFUSALS = {
  "a merge": ["gh pr merge 1", "gh pr merge 1 --squash"],
  "a push to the hub's base branch or to `main` or `master`": ["git push origin develop", "git push origin HEAD:develop", "git push origin main", "git push origin master"],
  "a plain force push": ["git push --force", "git push -f origin x"]
};

// The cell of README's "Worker permission prompts" row under the High column.
function highCell() {
  const rows = readme().split("\n").filter((l) => l.startsWith("| "));
  const header = rows.find((l) => l.startsWith("| What |")).split("|");
  const column = header.findIndex((c) => c.trim() === "**High**");
  assert.ok(column > 0, "README's level table has no High column");
  return rows.find((l) => l.startsWith("| Worker permission prompts |")).split("|")[column].trim();
}

// The rules allow.cjs writes into a fresh worktree at each level, a base branch after it ("high develop") passed on: Claude Code's settings and Codex's prefix rules.
function writtenRules(t, ...levels) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "readme-allow-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.writeFileSync(path.join(root, "gitconfig"), "");
  const env = { ...process.env, HOME: root, GIT_CONFIG_GLOBAL: path.join(root, "gitconfig"), GIT_CONFIG_NOSYSTEM: "1" };
  return levels.map((level) => {
    const wt = path.join(root, level);
    assert.strictEqual(spawnSync("git", ["init", "-q", wt], { env }).status, 0, "git init");
    const r = spawnSync(process.execPath, [path.join(ROOT, "skills", "hub", "scripts", "allow.cjs"), "write", wt, ...level.split(" ")], { env, encoding: "utf8" });
    assert.strictEqual(r.status, 0, r.stderr);
    const codex = fs.readFileSync(path.join(wt, ".codex", "rules", "vera-hub.rules"), "utf8");
    return {
      deny: JSON.parse(fs.readFileSync(path.join(wt, ".claude", "settings.local.json"), "utf8")).permissions.deny,
      codex: [...codex.matchAll(/prefix_rule\(([\s\S]*?)\n\)/g)].map(([, body]) => {
        const field = (k) => JSON.parse(body.match(new RegExp(`^\\s*${k} = (.*),$`, "m"))[1]);
        return { pattern: field("pattern"), decision: field("decision") };
      })
    };
  });
}

// Claude Code's Bash rule syntax as allow.test.cjs models it: `*` is any text, a trailing " *" also matches the bare command.
function claudeMatches(rule, cmd) {
  const body = rule.match(/^Bash\((.*)\)$/)[1];
  const esc = (s) => s.replace(/[.+?^${}()|[\]\\]/g, "\\$&");
  const re = body.endsWith(" *") && body.indexOf("*") === body.length - 1
    ? esc(body.slice(0, -2)) + "( .*)?"
    : body.split("*").map(esc).join(".*");
  return new RegExp(`^${re}$`).test(cmd);
}

// A Codex prefix rule matches a command whose first words are its pattern, each a word or a list of alternatives.
const codexForbids = (rules, cmd) => rules.some((r) => r.decision === "forbidden"
  && r.pattern.every((p, i) => [].concat(p).includes(cmd.split(" ")[i])));

test("README's High cell lists as refused only what a rule refuses, and names no delete", (t) => {
  const cell = highCell();
  const listed = cell.split("; ").filter((c) => c.endsWith(" are refused"));
  assert.strictEqual(listed.length, 1, "the High cell has no single list that ends with \"are refused\"");
  const [high] = writtenRules(t, "high develop");
  for (const item of listed[0].slice(0, -" are refused".length).split(/, and |, | and (?=a )/)) {
    assert.ok(Object.hasOwn(HIGH_REFUSALS, item), `the High cell says a rule refuses ${item}, and this test knows none that does`);
    for (const cmd of HIGH_REFUSALS[item]) {
      assert.ok(high.deny.some((r) => claudeMatches(r, cmd)), `no Claude Code rule refuses ${cmd}`);
      assert.ok(codexForbids(high.codex, cmd), `no Codex rule refuses ${cmd}`);
    }
  }
  assert.doesNotMatch(cell, /delet|remov|\brm\b/i, "the High cell names a delete, and no rule names one");
});

test("README's High cell says Codex refuses only the prompts the rules turn into refusals", (t) => {
  const cell = highCell();
  const CLAIM = "with refusals in place of its push and merge prompts and for a push to the hub's base branch";
  assert.ok(cell.includes(CLAIM), `the High cell does not say "${CLAIM}": Medium's rm prompts are not refused at High`);
  const [medium, high] = writtenRules(t, "medium", "high");
  const asked = medium.codex.filter((r) => r.decision === "prompt"
    && (r.pattern[0] === "git" && r.pattern[1] === "push" || r.pattern.join(" ") === "gh pr merge"));
  assert.ok(asked.length > 1, "Medium's Codex rules ask about no push or merge");
  for (const { pattern } of asked) {
    assert.ok(high.codex.some((r) => r.decision === "forbidden" && JSON.stringify(r.pattern) === JSON.stringify(pattern)),
      `high does not refuse what medium asks about: ${JSON.stringify(pattern)}`);
  }
  // Medium names the base branch in no rule, and even allows the second form.
  const [based] = writtenRules(t, "high develop");
  for (const cmd of ["git push origin develop", "git push -u origin HEAD HEAD:develop"]) {
    assert.ok(!codexForbids(high.codex, cmd) && codexForbids(based.codex, cmd), `the base branch changes nothing for ${cmd}`);
  }
  // No other words of the cell claim a refusal that neither this test nor the one above holds to a rule.
  const rest = cell.split("; ").filter((c) => !c.endsWith(" are refused")).join("; ").replace(CLAIM, "");
  assert.doesNotMatch(rest, /refus|forbid|den(y|ie)|block|reject|cannot|not allowed/i, "the High cell claims another refusal");
});
