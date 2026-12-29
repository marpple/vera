#!/usr/bin/env node
"use strict";
// Gives a Claude Code or Codex worker the permission rules of the hub's autonomy level, and takes them back.
//   node allow.cjs write <worktree> <very-low|low|medium|high> [base branch]
//   node allow.cjs remove <worktree>
//   node allow.cjs check <worktree>                      exit 1 while anything it wrote is still there
// It writes only <worktree>/.claude/settings.local.json, <worktree>/.codex/rules/vera-hub.rules, a
// .gitignore in each of .claude and .codex that keeps them out of git, and a record in the worktree's git
// dir. It never sets a permission mode and never reads or writes user settings. write exits 1 only when it
// wrote neither half. The base branch is the hub's own (baseBranch in state.js): high refuses a push to it as to main.
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

// Claude Code rule syntax (code.claude.com/docs/en/permissions, verified on 2.1.323). At medium, a rule without `*`
// matches one exact command, so only the three pushes the protocol uses run without a prompt; every other
// push asks, and the deny list refuses a plain force push as a second layer. It also refuses gh pr merge,
// bare or with anything after it, because the hub runs every merge (a merge through gh api, a gh alias, or a
// wrapper such as env X=y gh pr merge is not caught). Ask outranks allow, so a gh pr create
// aimed at another repo (--repo, -R with or without a
// space; --base stays allowed for stacked PRs), or one whose body comes from a file outside the worktree
// (--body-file or -F with a path that starts with /, ~ or $, or holds ..: gh would post that file to GitHub), still prompts. Rules match command text: a best-effort
// limit, not a boundary.
// Protect common literal targets. Never translate the Codex literal "*" into a Claude wildcard.
// A folder is the same target with a slash after it: an rm of the home folder written with that slash is refused as one without it is. A
// glob (a root or a home folder with a star) cannot be named here, as the star of a rule is a wildcard: Claude Code's own check of a
// dangerous rm asks before those.
const RM_DENY = ["/", ...["~", ".", "..", ".git", "./.git"].flatMap((p) => [p, `${p}/`]), ".git/*", "./.git/*"].flatMap((p) =>
  [`Bash(rm ${p})`, `Bash(rm * ${p})`, `Bash(rm ${p} *)`, `Bash(rm * ${p} *)`]);
// A Claude Code worker edits the body of its own PR without a prompt (protocol rule 6d), below high by these rules: gh pr edit with no number
// edits the PR of the worktree's branch, so the rule names no PR. It allows the one form "gh pr edit --body-file <name>".
// Ask outranks allow: a second word after the name (a number, a URL, --title, --base, a label), a name that starts with
// /, ~, $, - or a quote, and one that holds .. still prompt, and so does every other gh pr edit, which no rule names
// (a number first, --body, -F, --body-file=<name>). Still allowed: a name with a folder in it, and one that is a link.
// Codex has no such rule: a prefix rule cannot end a command, so it would also let a title or another PR through.
const EDIT = "gh pr edit --body-file";
const EDIT_ALLOW = [`Bash(${EDIT} *)`];
const EDIT_ASK = [`Bash(${EDIT} * *)`, ...["/", "~", "$", "-", '"', "'"].map((p) => `Bash(${EDIT} ${p}*)`), `Bash(${EDIT} *..*)`];
const LOW = { allow: ["Bash(rm *)", ...EDIT_ALLOW], ask: EDIT_ASK, deny: RM_DENY };
const MEDIUM = {
  allow: ["Bash(git push)", "Bash(git push -u origin HEAD)", "Bash(git push --force-with-lease)",
    "Bash(gh pr create *)", "Bash(rm *)", ...EDIT_ALLOW],
  ask: [...EDIT_ASK, "Bash(gh pr create --repo *)", "Bash(gh pr create * --repo *)", "Bash(gh pr create --repo=*)",
    "Bash(gh pr create * --repo=*)", "Bash(gh pr create -R*)", "Bash(gh pr create * -R*)",
    ...["--body-file", "-F"].flatMap((f) => ["/", "~", "$", "=/", "=~", "=$"].map((p) => `Bash(gh pr create *${f}${p.startsWith("=") ? p : ` ${p}`}*)`)
      .concat([`Bash(gh pr create *${f}*..*)`]))],
  deny: [...RM_DENY, "Bash(git push --force *)", "Bash(git push * --force)", "Bash(git push * --force *)",
    "Bash(git push -f *)", "Bash(git push * -f)", "Bash(git push * -f *)", "Bash(git push * +*)",
    "Bash(gh pr merge)", "Bash(gh pr merge *)"],
};
// At high, a bare tool name allows every use of it, so every command and edit runs without a prompt, outside the
// working directories too. Nothing asks, so a worker never waits for the developer: what high keeps out is refused
// instead. That is medium's deny list, a force push with -f bundled with one other flag (BUNDLED, in either order),
// gh pr merge with -R or --repo before pr, and a push to main or master (the hub runs every merge), with --mirror,
// --all and --branches, which push them too (--mirror forces it); the pushes also with git -C <path> push.
// High keeps the same literal rm guards. gh * pr merge * is not written: it would refuse the
// protocol's gh pr create of a PR whose title holds "pr merge". The protocol's own pushes and gh pr create stay
// allowed. What still asks: the developer's own ask rules, Claude Code's protected paths, an rm of a critical path
// and one Claude Code flags as dangerous (no allow rule turns those off), and tools no rule here names (MCP).
// BUNDLED is every other one-letter flag git push takes (git push -h), so with -ff no two-letter bundle with f in it
// runs: -f4 forces as -fu does. -of is no force push (f is the value of -o), and is refused with the rest. A longer bundle
// (-fuq) is not matched. references/allow-list.md names these letters, and tests/allow.test.cjs compares the two.
const BUNDLED = ["u", "d", "q", "v", "n", "o", "4", "6"];
const FORCE_HIGH = ["--force", "-f", "-ff", ...BUNDLED.flatMap((c) => [`-f${c}`, `-${c}f`])];
const PUSH_FLAGS = [...FORCE_HIGH, "--mirror", "--all", "--branches"];
const PUSHES = ["git push", "git -C * push"];
const pushTo = (p, b) => [` ${b}`, `:${b}`, `:refs/heads/${b}`, ` refs/heads/${b}`].flatMap((t) => [`Bash(${p} *${t})`, `Bash(${p} *${t} *)`]);
const HIGH = {
  allow: ["Bash", "Edit", "Write", "Read", "NotebookEdit", "Glob", "Grep", "WebFetch", "WebSearch"],
  ask: [],
  deny: [...new Set([...MEDIUM.deny, "Bash(gh * pr merge)", "Bash(gh -R* pr merge *)", "Bash(gh --repo* pr merge *)",
    // A trailing " *" matches the bare command only when it is the rule's one wildcard, so git -C * push needs the bare form too.
    ...PUSHES.flatMap((p) => [
      ...PUSH_FLAGS.flatMap((f) => [`Bash(${p} ${f} *)`, `Bash(${p} * ${f})`, `Bash(${p} * ${f} *)`, ...(p.includes("*") ? [`Bash(${p} ${f})`] : [])]),
      `Bash(${p} * +*)`,
      ...["main", "master"].flatMap((b) => pushTo(p, b))])])],
};
const RULES = { "very-low": LOW, low: LOW, medium: MEDIUM, high: HIGH };
// A hub on another base branch than main or master: high refuses a push to that branch in the same forms. The name goes
// into the rules as it is, so it may hold only characters that mean themselves in both rule languages and in a shell, and
// is not a word of the pushes every worker uses. A + forces a push and an = or % expands only at the start of a word.
const wrongName = (b) => (/^(origin|refs)\//.test(b) ? "starts with origin/ or refs/: pass the bare branch name, such as develop"
  : !/^[\p{L}\p{N}_][\p{L}\p{M}\p{N}._/@+=,%-]*$/u.test(b) || ["HEAD", "origin"].includes(b) ? "could change what a rule means: a name starts with "
    + "a letter, a digit or _, holds nothing else but . / - @ + = , and %, and is not HEAD or origin" : "");
const claudeRules = (level, base) => (base ? { ...RULES[level], deny: [...RULES[level].deny, ...PUSHES.flatMap((p) => pushTo(p, base))] } : RULES[level]);
const KEYS = ["allow", "ask", "deny"];
// Codex prefix_rule syntax (developers.openai.com/codex/rules, measured on Codex CLI 0.166.0): a rule
// matches a command whose argument list starts with its pattern, each position a literal or a list of
// alternatives, and the most restrictive match wins (forbidden, then prompt, then allow). There are no
// wildcards, so these guard fewer forms than the Claude rules, and an allow rule also allows whatever
// follows its pattern: the prompt rules after each push allow name the forms that would reach main, widen
// the push, or change how it runs. -f beside --force-with-lease drops the lease, so it is a plain force push.
// Codex checks each rule's match and not_match examples when it loads the file.
const UP = ["-u", "--set-upstream"];
const FORCE_MEDIUM = ["--force", "-f", "-fu", "-uf", "-fd", "-df", "-fq", "-qf", "-fv", "-vf"]; // medium's bytes are pinned by a test
const refsTo = (branches) => branches.flatMap((b) => [b, `refs/heads/${b}`]).flatMap((r) => [r, `HEAD:${r}`]).flatMap((r) => [r, `+${r}`])
  .concat(branches.flatMap((b) => [`:${b}`, `:refs/heads/${b}`]));
const WIDE = ["--delete", "-d", "-dq", "-qd", "-du", "-ud", "--mirror", "--all", "--branches", "--tags", "--prune"];
const EXTRA = ["--no-verify", "-o", "--push-option", "-q", "--quiet", "-v", "--verbose", "--force-with-lease", "--force-if-includes",
  "--atomic", "--follow-tags"];
const LEAD = ["--no-verify", "-q", "--quiet", "-v", "--verbose", "--atomic", "--follow-tags", "--force-if-includes", "--porcelain",
  "--signed", "--thin", "--no-thin", "--progress"]; // flags without a value that may come before the remote
const PRE = [...UP, ...LEAD];
const RM_FLAGS = ["-r", "-rf", "-fr", "-R", "-Rf", "-fR", "-f", "--", "--force", "--recursive"];
const RM_PATHS = ["~", "..", ".", ".git", "./.git"].flatMap((p) => [p, `${p}/`, `${p}/*`]).concat(["/", "/*", "*", ".*", "./.*"]);
const RM_TEXT = "vera hub: protect critical literal deletion targets";
const RM_RULES = [
  { pattern: ["rm"], decision: "allow", justification: "vera hub: workers decide which in-scope files to remove",
    match: ["rm notes.txt", "rm -f /tmp/script.js"], not_match: ["rmdir tmp"] },
  { pattern: ["rm", RM_PATHS], decision: "forbidden", justification: RM_TEXT, match: ["rm .git"], not_match: ["rm notes.txt"] },
  { pattern: ["rm", RM_FLAGS, RM_PATHS], decision: "forbidden",
    justification: RM_TEXT,
    match: ["rm -rf /", "rm -r ..", "rm -fr ~", "rm -rf .git", "rm -rf .", "rm -rf ./.git"], not_match: ["rm -rf src", "rm notes.txt"] },
  { pattern: ["rm", RM_FLAGS, RM_FLAGS, RM_PATHS], decision: "forbidden",
    justification: RM_TEXT,
    match: ["rm -rf -- /", "rm -r -f /"], not_match: ["rm -rf -- src"] },
  { pattern: ["rm", RM_FLAGS, RM_FLAGS, "--", RM_PATHS], decision: "forbidden", justification: RM_TEXT,
    match: ["rm -r -f -- /"], not_match: ["rm -r -f -- src"] },
];
const NO_FORCE = "vera hub: no plain force push; use git push --force-with-lease";
const REPO_RULE = { pattern: ["gh", "pr", "create", ["--repo", "-R"]], decision: "prompt",
  justification: "vera hub: a PR in another repo needs the developer",
  match: ["gh pr create --repo o/r", "gh pr create -R o/r"], not_match: ["gh pr create --base feat/a"] };
// The medium rules. At high the same allow rules stand, every rule that asks refuses instead (forbidden), so it
// never waits for the developer, the rule that asks for a PR in another repo goes, and the force rules
// hold FORCE_HIGH, the two-letter bundles the Claude rules refuse. No rule can allow every
// command: a command no rule names follows the session's own approval settings.
// base is the hub's base branch at high; other is a branch no rule guards, for the examples.
const codexRules = (FORCE, base) => {
  const MAIN = refsTo(["main", "master", ...(base ? [base] : [])]), TARGET = [...MAIN, ...WIDE, "+HEAD"], other = base ? `${base}-fix` : "feat/a";
  const NO_MAIN = `vera hub: a push to ${base ? `${base}, ` : ""}main or master, or a wider push, needs the developer`;
  return [
  { pattern: ["git", "push", "-u", "origin", "HEAD"], decision: "allow", justification: "vera hub: the push workers use",
    match: ["git push -u origin HEAD"], not_match: ["git push -u origin HEAD:main", "git push origin HEAD"] },
  { pattern: ["git", "push", PRE, "origin", "HEAD", [...TARGET, ...EXTRA]], decision: "prompt",
    justification: "vera hub: workers push origin HEAD with nothing after it",
    match: ["git push -u origin HEAD +HEAD:main", "git push --set-upstream origin HEAD --delete main"], not_match: ["git push -u origin HEAD"] },
  { pattern: ["git", "push", "--force-with-lease"], decision: "allow", justification: "vera hub: the push after a rebase",
    match: ["git push --force-with-lease"], not_match: ["git push --force"] },
  { pattern: ["git", "push", "--force-with-lease", ["origin", "--repo", "--repo=origin", ...UP, ...WIDE, ...EXTRA, ...MAIN]],
    decision: "prompt", justification: "vera hub: workers push --force-with-lease with nothing after it",
    match: ["git push --force-with-lease origin main", "git push --force-with-lease -u origin HEAD:main"], not_match: ["git push --force-with-lease"] },
  { pattern: ["gh", "pr", "create"], decision: "allow", justification: "vera hub: opening the item's PR",
    match: ["gh pr create --base feat/a --title t"], not_match: ["gh pr merge 1"] },
  REPO_RULE,
  { pattern: ["gh", "pr", "merge"], decision: "prompt", justification: "vera hub: workers never merge; the hub does, from its own session",
    match: ["gh pr merge 1", "gh pr merge 1 --admin"], not_match: ["gh pr create --title t"] },
  ...RM_RULES,
  { pattern: ["git", "push", "origin", [...TARGET, "--force-with-lease"]], decision: "prompt",
    justification: NO_MAIN,
    match: ["git push origin main", "git push origin HEAD:refs/heads/master", "git push origin --delete main"], not_match: [`git push origin ${other}`] },
  { pattern: ["git", "push", "origin", PRE, TARGET], decision: "prompt",
    justification: NO_MAIN,
    match: ["git push origin -u HEAD:main", "git push origin --no-verify main"], not_match: [`git push origin -u ${other}`] },
  { pattern: ["git", "push", "origin", "HEAD", TARGET], decision: "prompt",
    justification: NO_MAIN,
    match: ["git push origin HEAD --delete feat/x", "git push origin HEAD :main"], not_match: ["git push origin HEAD"] },
  { pattern: ["git", "push", WIDE], decision: "prompt", justification: "vera hub: a wider push needs the developer",
    match: ["git push -d origin feat/x", "git push --mirror"], not_match: ["git push -u origin HEAD"] },
  { pattern: ["git", "push", PRE, [...WIDE, "--force-with-lease"]], decision: "prompt",
    justification: "vera hub: a wider push, or a lease after another flag, needs the developer",
    match: ["git push -u --delete origin feat/x", "git push --no-verify --force-with-lease origin main"], not_match: ["git push -u origin HEAD"] },
  { pattern: ["git", "push", PRE, "origin", TARGET], decision: "prompt",
    justification: NO_MAIN,
    match: ["git push -u origin main", "git push --no-verify origin main"], not_match: ["git push -u origin HEAD"] },
  { pattern: ["git", "push", PRE, PRE, "origin", TARGET], decision: "prompt",
    justification: NO_MAIN,
    match: ["git push --no-verify -u origin HEAD:main", "git push -u --no-verify origin HEAD:main"], not_match: ["git push --no-verify -u origin HEAD"] },
  { pattern: ["git", "push", FORCE], decision: "forbidden", justification: NO_FORCE,
    match: ["git push --force", "git push -f origin x", "git push -fu origin HEAD"], not_match: ["git push --force-with-lease"] },
  { pattern: ["git", "push", PRE, FORCE], decision: "forbidden", justification: NO_FORCE,
    match: ["git push --no-verify --force", "git push -u -f origin HEAD"], not_match: ["git push --no-verify origin feat/a"] },
  { pattern: ["git", "push", PRE, PRE, FORCE], decision: "forbidden", justification: NO_FORCE,
    match: ["git push --no-verify -u -f origin HEAD"], not_match: ["git push --no-verify -u origin HEAD"] },
  { pattern: ["git", "push", "origin", FORCE], decision: "forbidden", justification: NO_FORCE,
    match: ["git push origin --force", "git push origin -f x"], not_match: ["git push origin --force-with-lease"] },
  { pattern: ["git", "push", "origin", "HEAD", FORCE], decision: "forbidden", justification: NO_FORCE,
    match: ["git push origin HEAD --force", "git push origin HEAD -f"], not_match: ["git push origin HEAD"] },
  { pattern: ["git", "push", PRE, "origin", "HEAD", FORCE], decision: "forbidden", justification: NO_FORCE,
    match: ["git push -u origin HEAD --force", "git push -u origin HEAD -fu", "git push -q origin HEAD --force"],
    not_match: ["git push -u origin HEAD --force-with-lease"] },
  { pattern: ["git", "push", PRE, "origin", FORCE], decision: "forbidden", justification: NO_FORCE,
    match: ["git push -u origin --force", "git push --no-verify origin -f"], not_match: ["git push -u origin HEAD"] },
  { pattern: ["git", "push", PRE, PRE, "origin", FORCE], decision: "forbidden", justification: NO_FORCE,
    match: ["git push --no-verify -u origin --force", "git push -u --no-verify origin -f"], not_match: ["git push --no-verify -u origin HEAD"] },
  { pattern: ["git", "push", PRE, PRE, "origin", "HEAD", FORCE], decision: "forbidden", justification: NO_FORCE,
    match: ["git push --no-verify -u origin HEAD --force"], not_match: ["git push --no-verify -u origin HEAD"] },
  { pattern: ["git", "push", "origin", PRE, FORCE], decision: "forbidden", justification: NO_FORCE,
    match: ["git push origin -u --force", "git push origin --no-verify -f HEAD"], not_match: ["git push origin -u feat/a"] },
  { pattern: ["git", "push", "--force-with-lease", FORCE], decision: "forbidden", justification: NO_FORCE,
    match: ["git push --force-with-lease -f", "git push --force-with-lease -fu"], not_match: ["git push --force-with-lease origin"] },
  ];
};
const CODEX_RULES = { "very-low": () => RM_RULES, low: () => RM_RULES, medium: () => codexRules(FORCE_MEDIUM),
  high: (base) => codexRules(FORCE_HIGH, base).filter((r) => r !== REPO_RULE).map((r) => (r.decision === "prompt" ? { ...r, decision: "forbidden" } : r)) };
const codexText = (level, base) => `# vera hub allow.cjs: written for one worker and removed with its allow list.
# All levels allow rm, including outside the worktree. Only some literal targets are refused.
# Prefix rules cannot resolve expansions, later operands, arbitrary flags or path aliases.
${CODEX_RULES[level]() === RM_RULES ? "" : `# Codex matches only the start of a command's argument list, so these rules are best-effort and weaker than
# the Claude rules beside them, and anything appended after an allowed prefix also runs. Codex cannot say
# "exactly this argument list", so the allow rules cannot be narrower: the ${level === "high" ? "forbidden" : "prompt"} rules name the common words
# after "git push -u origin HEAD" and "git push --force-with-lease" that reach main or master, widen the push,
# or change how it runs, and any other word there still runs. The bare git push and git push origin follow
# git's push.default and upstream configuration and are not guarded. Not matched: another source before :main
# (HEAD~3:main, main:main), a second refspec after HEAD (git push -u origin HEAD feat/a +HEAD:main), a branch
# other than main or master after + or : (+feat/x, :feat/x), a flag in a later position
# (gh pr create --title t --repo o/r, git push origin feat/x --force), a flag with a value before the remote
# (git push -o ci.skip origin main),
# more than two flags before the remote, or one not listed (git push -q --no-verify -u origin main, git push -4 origin main),
# longer bundled short flags (-fuq), a joined value (-Ro/r, --repo=o/r,
# --force-with-lease=main), git options before the subcommand (git -C . push --force),
${level === "high" ? `# and remotes other than origin.
# At high the rules that ask at medium refuse instead and gh pr create may name another repo.
# A command no rule names follows the session's own approval settings.` : `# and remotes other than origin.
# A session that bypasses approvals refuses a "prompt" command too.`}`}
${base ? `# Guarded as main and master are, the hub's base branch: ${base}\n` : ""}
` + CODEX_RULES[level](base).map((r) => `prefix_rule(\n${Object.entries(r).map(([k, v]) => `    ${k} = ${JSON.stringify(v)},\n`).join("")})\n`).join("\n");
// The texts write may have put where this one stands: a file whose record is gone is known by its text, which names its base.
const codexTexts = (text) => Object.keys(CODEX_RULES).map((level) => codexText(level, level === "high" ? (text.match(/^# Guarded as .*: (\S+)$/m) || [])[1] : undefined));
const IGNORE = "# vera hub allow.cjs: removed with its allow list\nsettings.local.json\n.gitignore\n";
const CODEX_IGNORE = "# vera hub allow.cjs: removed with its allow list\nrules/vera-hub.rules\n.gitignore\n";

const [cmd, arg, level, given] = process.argv.slice(2);
if (!arg || !["write", "remove", "check"].includes(cmd) || (cmd === "write" && !Object.hasOwn(RULES, level))) {
  console.error("usage: node allow.cjs write <worktree> <very-low|low|medium|high> [base branch] | remove <worktree> | check <worktree>");
  process.exit(2);
}
const wt = path.resolve(arg);
const fail = (code, msg) => { console.error(msg); process.exit(code); };
const dir = path.join(wt, ".claude");
const file = path.join(dir, "settings.local.json");
const ignore = path.join(dir, ".gitignore");
const codexDir = path.join(wt, ".codex");
const rulesDir = path.join(codexDir, "rules");
const rulesFile = path.join(rulesDir, "vera-hub.rules");
const codexIgnore = path.join(codexDir, ".gitignore");
// Exit 2, as for usage: exit 1 would read as "still there" to check and "wrote neither half" to write.
const git = (...args) => {
  const r = spawnSync("git", ["-C", wt, ...args], { encoding: "utf8" });
  return r.error ? fail(2, `git did not run: ${r.error.message}`) : r;
};
const top = git("rev-parse", "--show-toplevel").stdout.trim();
if (!top || fs.realpathSync(top) !== fs.realpathSync(wt)) fail(2, `not a git worktree root: ${wt}`);
const record = path.join(git("rev-parse", "--absolute-git-dir").stdout.trim(), "vera-hub-allow.json");
// lstat, not existsSync: existsSync follows a link, so a dangling one would pass and a write would land at its target.
// A symlink or broken JSON stops only the half whose files hold it: write skips that half, remove refuses only
// for a half the record says was written, and check never reads through a link.
const isLink = (p) => { try { return fs.lstatSync(p).isSymbolicLink(); } catch { return false; } };
const CLAUDE_PATHS = [dir, file, ignore];
const CODEX_PATHS = [codexDir, rulesDir, rulesFile, codexIgnore];
const refuseLinks = (paths) => { const p = paths.find(isLink); if (p) fail(1, `refused: ${p} is a symlink`); };
const parse = (text, f) => { try { return JSON.parse(text); } catch { return fail(1, `not valid JSON: ${f}`); } };
const readJson = (f) => (fs.existsSync(f) ? parse(fs.readFileSync(f, "utf8"), f) : null);
// The merge needs an object at the root and, where they exist, a permissions object holding lists.
const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const validSettings = (text) => {
  let s;
  try { s = JSON.parse(text); } catch { return false; }
  return isObject(s) && (s.permissions === undefined || (isObject(s.permissions)
    && KEYS.every((k) => s.permissions[k] === undefined || Array.isArray(s.permissions[k]))));
};
// remove and check read the file the script wrote; a shape the merge cannot read stops them with a plain message.
const readSettings = (text) => (validSettings(text) ? JSON.parse(text) : fail(1, `not valid JSON settings: ${file}`));
// A .gitignore the script made goes only while it still holds the script's text; one the developer edited stays.
const dropIgnore = (f, text) => {
  if (!fs.existsSync(f)) return;
  if (fs.readFileSync(f, "utf8") === text) fs.rmSync(f);
  else console.error(`left ${f}: it changed since allow.cjs wrote it`);
};
const claudeHalf = (rec) => rec && (rec.claude === undefined ? rec : rec.claude); // a 0.1.1 record keeps it at the top

function remove() {
  const rec = readJson(record);
  if (!rec) return;
  const claude = claudeHalf(rec);
  if (claude) refuseLinks(CLAUDE_PATHS);
  if (rec.codex) refuseLinks(CODEX_PATHS);
  if (rec.codex?.written && fs.existsSync(rulesFile)) {
    const current = fs.readFileSync(rulesFile, "utf8");
    if (current !== rec.codex.written && current !== rec.codex.original)
      fail(2, `Codex rules changed after installation. Preserve the edits and reconcile before cleanup: ${rulesFile}`);
  }
  const now = claude && fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null;
  if (claude && now === claude.written) {
    if (claude.original === null) fs.rmSync(file);
    else fs.writeFileSync(file, claude.original);
  } else if (now !== null) { // changed since the write: take out only the rules it added
    const settings = readSettings(now);
    for (const key of KEYS) {
      const list = settings.permissions && settings.permissions[key];
      if (list) settings.permissions[key] = list.filter((r) => !claude.added[key].includes(r));
    }
    fs.writeFileSync(file, JSON.stringify(settings, null, 2) + "\n");
  }
  if (claude && claude.madeIgnore) dropIgnore(ignore, IGNORE);
  if (claude && claude.madeDir && fs.existsSync(dir) && fs.readdirSync(dir).length === 0) fs.rmdirSync(dir);
  if (rec.codex) { // the rules file carries this script's name, so it goes back to what was there
    if (rec.codex.original === null) fs.rmSync(rulesFile, { force: true });
    else {
      fs.mkdirSync(rulesDir, { recursive: true }); // .codex may have been deleted since the write
      fs.writeFileSync(rulesFile, rec.codex.original);
    }
    if (rec.codex.madeIgnore) dropIgnore(codexIgnore, CODEX_IGNORE);
    for (const [d, made] of [[rulesDir, rec.codex.madeRulesDir], [codexDir, rec.codex.madeDir]]) {
      if (made && fs.existsSync(d) && fs.readdirSync(d).length === 0) fs.rmdirSync(d);
    }
  }
  fs.rmSync(record);
}

// Each half (Claude, Codex) is written on its own, so a repo that owns one half's files still lets the other agent's
// workers run without prompts. A half is skipped when one of its paths is a symlink, when git tracks its file
// (git add -A would commit the rules), when git would show its file and the repo owns that half's .gitignore,
// or when its existing file is not valid JSON settings.
function skipped(paths, f, owner, agent, json) {
  const link = paths.find(isLink);
  let why = link ? `${link} is a symlink` : "";
  if (!why && git("ls-files", "--error-unmatch", f).status === 0) why = `${f} is tracked by git`;
  const shown = !why && git("check-ignore", "-q", "--no-index", f).status !== 0;
  if (shown && fs.existsSync(owner)) why = `git would show ${f} and the repo owns ${owner}`;
  if (!why && json && fs.existsSync(f) && !validSettings(fs.readFileSync(f, "utf8"))) why = `not valid JSON settings: ${f}`;
  if (why) console.error(`not written: ${why}; a ${agent} worker keeps its prompts`);
  return why ? null : { madeIgnore: shown };
}

function write() {
  const base = level === "high" && given !== undefined && !["main", "master"].includes(given) ? given : undefined;
  const wrong = base === undefined ? "" : wrongName(base);
  if (wrong) fail(1, `refused: the base branch name ${JSON.stringify(base)} ${wrong}; nothing changed in ${wt}`);
  remove();

  const rec = { level, claude: skipped(CLAUDE_PATHS, file, ignore, "Claude Code", true),
    codex: skipped(CODEX_PATHS, rulesFile, codexIgnore, "Codex", false) };
  if (!rec.claude && !rec.codex) process.exit(1);
  const { claude, codex } = rec;
  if (claude) {
    Object.assign(claude, { original: fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null, madeDir: !fs.existsSync(dir), added: {} });
    const settings = claude.original === null ? {} : parse(claude.original, file);
    settings.permissions = settings.permissions || {};
    for (const [key, rules] of Object.entries(claudeRules(level, base))) {
      const list = settings.permissions[key] || [];
      claude.added[key] = rules.filter((r) => !list.includes(r));
      settings.permissions[key] = [...list, ...claude.added[key]];
    }
    claude.written = JSON.stringify(settings, null, 2) + "\n";
  }
  if (codex) Object.assign(codex, { original: fs.existsSync(rulesFile) ? fs.readFileSync(rulesFile, "utf8") : null,
    madeDir: !fs.existsSync(codexDir), madeRulesDir: !fs.existsSync(rulesDir) });
  if (codex) codex.written = (codex.original ? codex.original + "\n" : "") + codexText(level, base);
  fs.writeFileSync(record, JSON.stringify(rec, null, 2) + "\n");
  if (claude) {
    fs.mkdirSync(dir, { recursive: true });
    if (claude.madeIgnore) fs.writeFileSync(ignore, IGNORE);
    fs.writeFileSync(file, claude.written);
  }
  if (codex) {
    fs.mkdirSync(rulesDir, { recursive: true });
    if (codex.madeIgnore) fs.writeFileSync(codexIgnore, CODEX_IGNORE);
    fs.writeFileSync(rulesFile, codex.written);
  }
  console.log(`wrote ${level} rules to ${[claude && file, codex && rulesFile].filter(Boolean).join(" and ")}${level === "high" ? `; they refuse a push to ${["main", "master", base].filter(Boolean).join(", ")}` : ""}`);
}

// remove deletes the record last, so a remove that stopped halfway leaves it for check to report.
function check() {
  const left = [];
  const rec = readJson(record);
  if (rec) left.push(`record ${record}`);
  const linked = (paths) => paths.some(isLink); // never written through, so nothing of ours is behind it
  for (const [f, texts, paths] of [[ignore, () => [IGNORE], CLAUDE_PATHS], [codexIgnore, () => [CODEX_IGNORE], CODEX_PATHS],
    [rulesFile, codexTexts, CODEX_PATHS]]) {
    const text = !linked(paths) && fs.existsSync(f) ? fs.readFileSync(f, "utf8") : null;
    if (text !== null && texts(text).includes(text)) left.push(`file ${f}`);
  }
  const claude = claudeHalf(rec);
  const now = claude && !linked(CLAUDE_PATHS) && fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null;
  const p = now === null ? {} : readSettings(now).permissions || {};
  for (const [key, rules] of Object.entries(claude ? claude.added : {})) { // rules the original held are not ours
    for (const r of rules) if ((p[key] || []).includes(r)) left.push(`${key} ${r} in ${file}`);
  }
  for (const line of left) console.log(`left: ${line}`);
  if (left.length) process.exit(1);
  console.log(`clean: ${wt}`);
}

({ write, remove, check })[cmd]();
