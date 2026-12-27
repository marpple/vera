#!/usr/bin/env node
"use strict";
// Checks what a new Vera hub needs before it starts. Installs nothing.
// --runtime claude-app checks the Claude desktop app instead of Orca (SKILL.md, "Runtime").
// --gh-user <login> asks GitHub as that logged-in account in place of gh's active one, without switching it: for a repo the
// active account cannot see. The hub then writes the login as `ghUser` in state.js (references/start.md, "Another gh account").
// Prints one "ok:" line and exits 0, or one "missing:" line per failed check and exits 1.
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

// --runtime <name> or --runtime=<name>, --gh-user <login> or --gh-user=<login>. Anything else is refused: a misspelt flag must
// not fall back to checking Orca, and a login gh would read as a flag must not reach it.
const USAGE = "missing: usage: node preflight.cjs [--runtime orca|claude-app] [--gh-user <login>]";
const argv = process.argv.slice(2).flatMap((a) => (a.startsWith("--runtime=") ? ["--runtime", a.slice(10)] : a.startsWith("--gh-user=") ? ["--gh-user", a.slice(10)] : [a]));
const at = argv.indexOf("--gh-user"), GH_USER = at < 0 ? "" : argv.splice(at, 2)[1];
if (at >= 0 && !/^[A-Za-z0-9](?:[-_]?[A-Za-z0-9]){0,38}$/.test(GH_USER || "")) {
  console.log(USAGE);
  process.exit(1);
}
const RUNTIME = argv.length === 0 ? "orca" : argv[1];
if (argv.length !== 0 && !(argv.length === 2 && argv[0] === "--runtime" && ["orca", "claude-app"].includes(RUNTIME))) {
  console.log(USAGE);
  process.exit(1);
}

const TIMEOUT_MS = Number(process.env.PREFLIGHT_TIMEOUT_MS) || 10000;

// Runs a tool; ok is false when it is absent, fails, or outlives the timeout.
// The timeout kills only the direct child: a hung tool's own children may keep running.
function run(cmd, args, env = process.env) {
  const r = spawnSync(cmd, args, { env, encoding: "utf8", timeout: TIMEOUT_MS, killSignal: "SIGKILL" });
  const stdout = r.stdout || "", stderr = r.stderr || "", out = `${stdout}${stderr}`;
  return { ok: !r.error && r.status === 0, status: r.status, stdout, stderr, absent: r.error && r.error.code === "ENOENT", hung: r.error && r.error.code === "ETIMEDOUT", out };
}

function why(r, tool) {
  if (r.absent) return `${tool} is not installed`;
  if (r.hung) return `${tool} did not answer within ${TIMEOUT_MS} ms`;
  return null;
}

// Codex runs a command in its sandbox unless the developer allows it outside; in there neither Orca nor GitHub answers,
// whatever their state is. Codex sets one of these for a command it runs that way.
const SANDBOXED = !!process.env.CODEX_SANDBOX || process.env.CODEX_SANDBOX_NETWORK_DISABLED === "1";
const OUTSIDE = "this ran inside Codex's sandbox: run it again outside the sandbox";

// Orca knows a hub by the ORCA_TERMINAL_HANDLE of its terminal, and Codex's `shell_environment_policy` can keep that from
// the commands it runs, where every `orca orchestration` command then fails. Codex itself still has it, so this reads it
// from the nearest process above that does, and prints nothing else of that process. Null when that process has no
// terminal or serves several sessions: a shared Codex server holds the handle of the tab that started it, and a hub that
// used it would take that tab's mail. A handle that is set already is compared too: a session resumed in another terminal
// still has the export of the first one in its conversation.
// A server is known by its own name, or by that word on its own after codex: an option's value may hold spaces, so nothing
// says which word is the subcommand. A folder with that name is none; a prompt with that word counts, the safe mistake.
const SERVER = /^\S*(app-server|exec-server|remote-control)(\s|$)|(^|[\s\/])codex\S*\s([^]*\s)?(app-server|exec-server|remote-control)(\s|$)/;
function codexTerminal() {
  const ps = (...a) => { const r = run("ps", a); return r.ok ? r.out.trim() : ""; };
  let pid = process.ppid;
  for (let i = 0; i < 12 && pid > 1; i++) {
    const [, parent, tty, command] = ps("ww", "-o", "ppid=,tty=,command=", "-p", String(pid)).match(/^(\d+)\s+(\S+)\s+([^]*)$/) || [];
    if (!parent || SERVER.test(command)) return null;
    const all = ps("eww", "-o", "command=", "-p", String(pid)); // the command, then its environment
    const handle = all.startsWith(command) && all.slice(command.length).match(/\sORCA_TERMINAL_HANDLE=(term_[\w-]+)(?=\s|$)/);
    if (handle) return /^\?+$/.test(tty) ? null : handle[1];
    pid = Number(parent);
  }
  return null;
}

const missing = [];
const found = {};

// The oldest Node a hub runs on is the oldest release line Node.js still maintains: the first line whose "end" has not
// passed in schedule.json of https://github.com/nodejs/Release. 22 ends on 2027-04-30, and then this is 24. The number is
// written here; tests/agents-md.test.cjs names every other place that repeats it and fails until each one follows.
const MIN_NODE = 22;
const major = Number(process.versions.node.split(".")[0]);
if (major >= MIN_NODE) found.node = process.version;
else missing.push(`node ${process.version} is older than ${MIN_NODE} — install node ${MIN_NODE} or newer: https://nodejs.org`);

// The merge preflight and codereview.cjs run `git merge-tree --write-tree`, which git has since this version. A version
// that cannot be read passes.
const MIN_GIT = "2.38";
const git = run("git", ["--version"]);
if (git.ok) {
  const [, version, gitMajor, gitMinor] = git.out.match(/^git version ((\d+)\.(\d+)(?:\.\d+)?)/m) || [];
  const [needMajor, needMinor] = MIN_GIT.split(".").map(Number);
  if (version && (Number(gitMajor) < needMajor || (Number(gitMajor) === needMajor && Number(gitMinor) < needMinor))) {
    missing.push(`git ${version} is older than ${MIN_GIT} — install git ${MIN_GIT} or newer: https://git-scm.com/downloads`);
  }
  found.git = version || git.out.trim();
} else missing.push(`${why(git, "git") || "git does not run"} — install git: https://git-scm.com/downloads`);

if (RUNTIME === "claude-app") {
  // Workers are Claude app sessions; sync.cjs reads their transcripts from here.
  const transcripts = path.join(os.homedir(), ".claude", "projects");
  if (!fs.existsSync(transcripts)) missing.push(`no Claude Code transcripts at ${transcripts} — run the hub from a Claude desktop app session`);
} else if (RUNTIME !== "orca") {
  missing.push(`unknown runtime "${RUNTIME}" — use orca or claude-app`);
} else {
  const orca = run("orca", ["--version"]);
  if (!orca.ok) {
    missing.push(`${why(orca, "Orca") || "the orca CLI does not run"} — get Orca at https://orca.dev`);
  } else {
    found.orca = orca.out.trim().split("\n")[0];
    const repos = run("orca", ["repo", "list", "--json"]);
    if (!repos.ok) {
      const said = repos.out.trim().split("\n")[0];
      missing.push(`Orca does not answer (${why(repos, "orca") || `orca repo list failed${said ? `: ${said}` : ""}`}) — ${SANDBOXED ? OUTSIDE : "open the Orca app if it is closed"}`);
    }
    const skill = run("orca", ["skills", "get", "orchestration"]);
    if (!skill.ok) missing.push(`the Orca orchestration skill is not available — run: orca skills install --skill orchestration`);
    // An Orca chat has no terminal: Orca knows it by its session, or by a token when several chats share one process.
    const chat = process.env.ORCA_AGENT_SESSION_ID || process.env.ORCA_AGENT_SESSION_TOOL_TOKEN;
    if (process.env.CODEX_THREAD_ID && !chat) {
      const set = process.env.ORCA_TERMINAL_HANDLE, handle = codexTerminal();
      const what = set ? `the ORCA_TERMINAL_HANDLE of this terminal: ${set} is another terminal's` : "ORCA_TERMINAL_HANDLE, which Codex's shell_environment_policy keeps from the commands it runs";
      if (handle && handle !== set) missing.push(`${what} — start every command of this hub with: export ORCA_TERMINAL_HANDLE=${handle};`);
      else if (!handle && !set) missing.push(`${what} — ${SANDBOXED ? OUTSIDE : `start Codex again in an Orca terminal, with: codex -c "shell_environment_policy.set.ORCA_TERMINAL_HANDLE='$ORCA_TERMINAL_HANDLE'"`}`);
    }
  }
}

// The variables that are set and whose token gh uses for `host` in place of its login, its first choice first; those of
// every host while the host is not known. `gh auth login` refuses while one is set, and this session keeps them.
function tokenVariables(host) {
  const github = ["GH_TOKEN", "GITHUB_TOKEN"], other = ["GH_ENTERPRISE_TOKEN", "GITHUB_ENTERPRISE_TOKEN"];
  const names = !host ? [...github, ...other] : host === "github.com" || host.endsWith(".ghe.com") ? github : other;
  return names.filter((name) => process.env[name]);
}
const without = (tokens) => (tokens.length ? `start this session again without ${tokens.join(" and ")} (or with a new token there), then ` : "");

// Why gh did not answer `asked`, from its exit code and its words: 4 is its code for no login. Of those words the line
// shows the first line only, without a token. The host is undefined until gh named the repo; a 401 names it in its URL.
function ghProblem(r, asked, host) {
  if (r.absent) return "gh is not installed — install the GitHub CLI: https://cli.github.com";
  if (SANDBOXED) return `gh cannot check its login — ${OUTSIDE}`;
  if (r.hung) return `gh did not answer within ${TIMEOUT_MS} ms — check the connection to GitHub, then run: ${asked}`;
  if (r.status === 4) return "gh is not logged in — run: gh auth login";
  if (/HTTP 401/.test(r.out)) {
    const [, api, own] = r.out.match(/\(https:\/\/(?:api\.([^\/\s]+)\/graphql|([^\/\s]+)\/api\/)/) || [];
    const at = host || api || own || "github.com", tokens = tokenVariables(at);
    if (GH_USER) return `${at} refused the token of the gh account ${GH_USER} — run: gh auth login --hostname ${at}`;
    const cause = tokens.length ? `${at} refused the token in ${tokens[0]}` : `gh is not logged in to ${at}`;
    return `${cause} — ${without(tokens)}run: gh auth login --hostname ${at}`;
  }
  if (/Resource not accessible by integration/.test(r.out)) {
    return `the token gh uses belongs to an app, not to a person — ${without(tokenVariables(host))}log in as yourself: gh auth login`;
  }
  const said = (r.stderr.trim() || r.stdout.trim() || "it gave no reason").split("\n")[0]
    .replace(/\b(gh[a-z]_|github_pat_)[\w.-]+|(?<=:\/\/)[^\s\/@]+(?=@)/g, "***");
  if (/no git remotes|git remotes configured|not a git repository|failed to run git/.test(r.out)) {
    return `this folder has no GitHub remote that gh can use (${said}) — run this in the folder of your repo, and check: git remote -v`;
  }
  if (/Could not resolve to a Repository|SAML|Resource not accessible by personal/.test(r.out)) {
    // Another account of this machine may have it: the hub can ask as that one, and gh's active account stays as it is for every other session.
    const other = `see your accounts with: gh auth status; when another one has access, run this again with --gh-user <login>, and write that login as ghUser in the state.js of a hub that already runs (references/start.md, "Another gh account"): the hub uses that account without switching gh`;
    return GH_USER ? `the gh account ${GH_USER} has no access to this repo (${said}) — give it access, or ${other}`
      : `the gh account has no access to this repo (${said}) — give it access, or ${other}; or ${without(tokenVariables(host))}log in to an account that has it: gh auth login`;
  }
  return `gh could not ask GitHub (${said}) — run: ${asked}`;
}

// Asks gh what the hub will ask it: this folder's repo, then who gh is on that repo's host. `gh auth status` also tests
// the accounts and hosts the hub never uses, and an older gh does not know the `--active` that would leave them out.
// GH_DEBUG and DEBUG would put gh's own trace before its reason, and the other two colour what it prints, into a pipe too.
const { GH_DEBUG, DEBUG, CLICOLOR_FORCE, GH_FORCE_TTY, ...ghEnv } = process.env;
let asked = "gh repo view", host;
// With --gh-user: that account's token, in the environment of these gh calls only. gh keeps a token per host, and the repo's
// host is in the remote that gh would ask about; github.com when git names none.
let account = "";
if (GH_USER) {
  const remote = run("git", ["remote", "get-url", "origin"]).stdout.trim(), [, named] = remote.match(/^(?:[a-z+]+:\/\/)?(?:[^@\/\s]+@)?([A-Za-z0-9][A-Za-z0-9.-]*)[:\/]/) || [];
  // Over ssh the name may be an alias of ssh's config (github.com-work), or GitHub's host for ssh over port 443: gh keeps its
  // token under the host itself. ssh says which host a name stands for, without connecting.
  const viaSsh = named && !/^https?:\/\//i.test(remote), real = viaSsh ? (run("ssh", ["-G", named]).stdout.match(/^hostname (\S+)$/m) || [])[1] : "";
  const host1 = String(real || named || "").toLowerCase().replace(/^ssh\.(?=github\.com$)/, "");
  const on = host1.includes(".") ? host1 : "github.com"; // a name without a dot is an alias ssh does not know, not a host
  for (const name of ["GH_TOKEN", "GITHUB_TOKEN", "GH_ENTERPRISE_TOKEN", "GITHUB_ENTERPRISE_TOKEN"]) delete ghEnv[name]; // with one set, gh answers with it for every account
  const token = run("gh", ["auth", "token", "--hostname", on, "--user", GH_USER], ghEnv);
  if (token.ok && token.stdout.trim()) ghEnv[on === "github.com" || on.endsWith(".ghe.com") ? "GH_TOKEN" : "GH_ENTERPRISE_TOKEN"] = token.stdout.trim();
  else account = token.absent ? "gh is not installed — install the GitHub CLI: https://cli.github.com"
    : /unknown flag: --user/.test(token.out) ? "this gh cannot name an account (gh auth token --user came with gh 2.40) — update gh, then run this again"
    : `the gh account ${GH_USER} is not logged in on ${on} — run: gh auth login --hostname ${on}, or name an account that gh auth status lists`;
}
let gh = account ? { ok: false } : run("gh", ["repo", "view", "--json", "url", "--jq", ".url"], ghEnv);
if (gh.ok) {
  host = gh.stdout.split("/")[2];
  asked = `gh api user --hostname ${host}`;
  gh = run("gh", ["api", "user", "--hostname", host, "--jq", ".login"], ghEnv);
}
if (gh.ok) found.gh = gh.stdout.trim();
else missing.push(account || ghProblem(gh, asked, host));

if (missing.length) {
  for (const line of missing) console.log(`missing: ${line}`);
  process.exit(1);
}
if (RUNTIME === "claude-app") console.log(`ok: claude-app, gh ${found.gh}, node ${found.node}, git ${found.git}`);
else console.log(`ok: orca ${found.orca}, gh ${found.gh}, node ${found.node}, git ${found.git}`);
