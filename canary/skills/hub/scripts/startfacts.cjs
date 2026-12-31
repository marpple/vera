#!/usr/bin/env node
"use strict";
// Reads what a hub that starts now would start from, and prints it as one JSON object. It only reads: no fetch, no file, no setting.
//   node <this skill's folder>/scripts/startfacts.cjs <repo path> [--base <branch>] [--gh-user <login>]
// --base: the start branch, the repo's default one without it. --gh-user: the gh account to ask as, as preflight.cjs takes it.
// Exit 0: { form: 1, at, <fact>: { ok: true, ... } | { ok: false, why }, ... }, also when facts are missing. `why` is one sentence with no
//   word of a tool's own; what was read of such a fact all the same stands beside it, and what was not is left out, never null or empty.
//   account       login, right on the repo: admin | write | read | none
//   agents        claude and codex, each { installed, signedIn }. Where Orca answers, installed is what Orca can start
//   startBranch   name, exists (on GitHub)
//   head          sha, short, subject, pr (the number the subject names, or null), at: GitHub's newest commit of that branch; sha is null with none
//   folder        of the main checkout: branch (null when detached), tracked and untracked (files not committed), unpushed (commits of its HEAD on
//                 no remote, as far as this clone fetched); { bare: true } alone where the repo has no such folder
//   ci            required (the checks and workflows that rulesets and the classic protection ask of a pull request into the branch), workflows (the
//                 files on the branch that a pull request starts), lastRun { name, conclusion, at } (the newest finished one on the branch) or null
//   pullRequests  the open ones into the branch: count, list of { number, title, author, branch, files, filesCut }, the newest first; cut is true when
//                 more are open than the `limit` listed, and filesCut when a pull request changes more than the FILES named
//   vera          version, channel: stable | canary, newer (the version that is out, or null)
// Exit 2: "cannot check: <reason>" for a wrong use, or a folder that is no git repository with a remote on GitHub.
// STARTFACTS_TIMEOUT_MS: the limit of one call, 6000 by default. Two calls in a row can hang, so the whole ends after twice that and a little.
const { spawn } = require("node:child_process");
const { parse, newer, ownVersion, latest, URL_DEFAULT } = require("./latest.cjs");

const PRS = 50, FILES = 100, RUNS = 20, RULES = 100;
const LIMIT = Number(process.env.STARTFACTS_TIMEOUT_MS) || 6000, END = Date.now() + 2 * LIMIT + 1500;
const SANDBOXED = !!process.env.CODEX_SANDBOX || process.env.CODEX_SANDBOX_NETWORK_DISABLED === "1";
const RIGHTS = { ADMIN: "admin", MAINTAIN: "write", WRITE: "write", TRIAGE: "read", READ: "read" };
const left = () => Math.max(1, Math.min(LIMIT, END - Date.now())), live = new Set(); // what a call may still take, and the tools that run
const kill = child => { try { process.kill(-child.pid, "SIGKILL"); } catch {} }; // the group: a tool's own children would outlive it, and hold its output open
const stop = why => { live.forEach(kill); console.log(`cannot check: ${why}`); process.exit(2); };

const args = process.argv.slice(2), pos = [];
let base = "", user = "";
while (args.length) {
  const a = args.shift();
  if (a === "--base" && /^[^-\s]\S*$/.test(args[0] || "")) base = args.shift();
  else if (a === "--gh-user" && /^[A-Za-z0-9](?:[-_]?[A-Za-z0-9]){0,38}$/.test(args[0] || "")) user = args.shift();
  else pos.push(a);
}
if (pos.length !== 1 || !pos[0] || pos[0].startsWith("-")) stop("usage: node startfacts.cjs <repo path> [--base <branch>] [--gh-user <login>]");

// Without what makes gh trace or colour its answers. git takes no lock (`git status` would write the index anew) and fetches no missing object.
const { GH_DEBUG, DEBUG, CLICOLOR_FORCE, GH_FORCE_TTY, ...inherited } = process.env;
const ENV = { ...inherited, LC_ALL: "C", GIT_OPTIONAL_LOCKS: "0", GIT_NO_LAZY_FETCH: "1", GIT_TERMINAL_PROMPT: "0", GH_PROMPT_DISABLED: "1" };
const { GH_TOKEN, GITHUB_TOKEN, GH_ENTERPRISE_TOKEN, GITHUB_ENTERPRISE_TOKEN, ...TOKENLESS } = ENV; // with one set, gh answers with it for every account
// Runs a tool in a process group of its own, and ends that group at the limit.
function run(cmd, a, env = ENV) {
  return new Promise(resolve => {
    const child = spawn(cmd, a, { env, stdio: ["ignore", "pipe", "pipe"], detached: true }), r = { cmd, status: null, out: "", err: "" };
    const end = more => { clearTimeout(timer); live.delete(child); resolve({ ...r, ...more }); };
    const timer = setTimeout(() => { kill(child); end({ hung: true }); }, left());
    live.add(child);
    child.stdout.setEncoding("utf8").on("data", d => { r.out += d; });
    child.stderr.setEncoding("utf8").on("data", d => { r.err += d; });
    child.on("error", e => end({ absent: e.code === "ENOENT" }));
    child.on("close", status => end({ status }));
  });
}
const git = (at, ...a) => run("git", ["-C", at, "-c", "core.fsmonitor=false", ...a]); // a monitor is a program that git would start

// Why something could not be read, in words of this script alone: a tool's own can hold an address, an organisation or a token.
class Unread extends Error { constructor(why, values) { super(why); this.values = values; } }
const HIDDEN = "this ran inside Codex's sandbox: run it again outside the sandbox";
function good(r) {
  if (r.status === 0) return r.out;
  throw new Unread(r.absent ? `${r.cmd} is not installed` : SANDBOXED && r.cmd !== "git" ? HIDDEN : r.hung ? `${r.cmd} did not answer within ${LIMIT / 1000} seconds`
    : r.cmd !== "gh" ? `${r.cmd} failed` : r.status === 4 ? "gh is not logged in" : /HTTP 401/.test(r.err) ? "GitHub refused the login of gh"
    : /rate limit/i.test(r.err) ? "GitHub's rate limit is reached" : /HTTP 40[34]/.test(r.err) ? "GitHub does not show it to this gh account" : "gh failed");
}
const json = r => JSON.parse(good(r));
const is = v => { if (!v) throw TypeError(); return v; }; // the answer has another form: fact() says so
const str = v => is(typeof v === "string" && v);
// One fact from its parts, each [what it reads, the tool, how]: a part that fails is named, and takes neither another part nor the run with it.
async function fact(...parts) {
  const got = await Promise.allSettled(parts.map(p => p[2]())), whys = new Map();
  got.forEach(({ reason }, i) => {
    if (!reason) return;
    const why = reason instanceof Unread ? reason.message : `${parts[i][1]} answered in a form this script does not know`;
    whys.set(why, [...(whys.get(why) || []), parts[i][0]]);
  });
  const values = Object.assign({}, ...got.map(g => g.value || g.reason.values));
  return whys.size ? { ok: false, why: [...whys].map(([why, whats]) => `${whats.join(" and ")} could not be read: ${why}`).join("; "), ...values } : { ok: true, ...values };
}

// The repo on GitHub, from the clone's remotes, origin first. An ssh name can stand for another host, which ssh says without connecting, and a
// host that is neither GitHub's nor GH_HOST is one when gh has a login for it. An Unread when git, ssh or gh could not be asked: only an answer
// says "no repository" or "not on GitHub", and in Codex's sandbox gh may not see its logins. A later remote is another repository: it is taken only
// once every one before it was answered as not on GitHub.
async function repoOf() {
  const r = await git(pos[0], "remote", "-v");
  if (/not a git repository|cannot change to/.test(r.err)) stop("this folder is no git repository");
  try { good(r); } catch (e) { return e; }
  const rows = [...r.out.matchAll(/^(.+?)\t(.+) \(fetch\)(?: \[.*\])?$/gm)].map(m => m.slice(1)).sort((a, b) => (b[0] === "origin") - (a[0] === "origin"));
  for (const [, url] of rows) {
    const [, scheme = "ssh", named = "", owner, name] = url.match(/^(?:([a-z+]+):\/\/)?(?:[^@\/\s]+@)?([A-Za-z0-9][A-Za-z0-9.-]*)(?::\d+)?[:\/]\/?([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/i) || [];
    if (!named) continue;
    let host = named.toLowerCase(), unsure = null;
    if (host !== "github.com" && !/^http/i.test(scheme)) {
      try { host = (good(await run("ssh", ["-G", host])).match(/^hostname (\S+)$/m) || [, host])[1].toLowerCase().replace(/^ssh\.(?=github\.com$)/, ""); } catch (e) { unsure = e; }
    }
    if (host === "github.com" || host.endsWith(".ghe.com") || host === ENV.GH_HOST) return { host, owner, name };
    const login = await run("gh", ["auth", "token", "--hostname", host], TOKENLESS);
    if (login.status === 0) return { host, owner, name };
    if (SANDBOXED || !/no oauth token/i.test(login.err)) try { good(login); } catch (e) { unsure ??= e; }
    if (unsure) return unsure;
  }
  return stop("no remote of this repository is on GitHub, or on a host gh is logged in to");
}

// Whether a pull request is one of the events a workflow's `on` names, read without a YAML parser: the value on its line, the keys or list
// items at the first indent under it, or the first level of a flow list or map. An input or a branch of that name stands deeper and is none.
function forPulls(text) {
  const lines = text.split(/\r?\n/).map(l => l.replace(/(^|\s)#.*$/, "").trimEnd()).filter(Boolean), at = lines.findIndex(l => /^(["']?)on\1\s*:/.test(l));
  if (at < 0) return false;
  const end = lines.findIndex((l, i) => i > at && /^[^\s\-\]}]/.test(l)), under = lines.slice(at + 1, end < 0 ? undefined : end), value = lines[at].replace(/^[^:]*:\s*/, "");
  let names = [value];
  if (/^\s*[[{]/.test(value || under[0])) {
    let flow = [value, ...under].join(" ").trim().slice(1, -1);
    for (let was; was !== flow;) { was = flow; flow = flow.replace(/[[{][^[\]{}]*[\]}]/g, ""); }
    names = flow.split(",");
  } else if (!value) names = under.filter(l => l.search(/\S/) === under[0].search(/\S/)).map(l => l.replace(/^\s*-\s+/, ""));
  return names.some(n => /^(["']?)pull_request(_target)?\1$/.test(n.split(":")[0].trim()));
}

// The three that need no GitHub repository.
async function agent(orca, id, a, signed) {
  const [o, r] = await Promise.all([orca, run(id, a)]);
  let ids = null;
  try { ids = json(o).result.agents.map(x => str(x.id)); } catch { if (r.absent && !o.absent) throw new Unread("orca did not say what it can start"); } // else the command itself tells
  if (ids ? !ids.includes(id) : r.absent) return { [id]: { installed: false, signedIn: false } };
  try {
    const signedIn = signed(r);
    if (typeof signedIn !== "boolean") is(good(r) === null);
    if (!signedIn && SANDBOXED) throw new Unread(HIDDEN); // the sandbox can keep the login from the command
    return { [id]: { installed: true, signedIn } };
  } catch (e) { throw new Unread(e instanceof Unread ? e.message : `${id} answered in a form this script does not know`, { [id]: { installed: true } }); }
}
const claude = r => r.out.startsWith("{") ? JSON.parse(r.out).loggedIn : null;
const codex = r => r.status === 0 && /^Logged in/m.test(r.out + r.err) ? true : /^Not logged in/m.test(r.out + r.err) ? false : null;
async function folder() {
  const [main] = good(await git(pos[0], "worktree", "list", "--porcelain")).split("\n\n"), dir = str(main.split("\n")[0].slice("worktree ".length)); // git lists the main one first
  if (/^bare$/m.test(main)) return { bare: true };
  const [status, ahead] = await Promise.all([git(dir, "status", "--porcelain=v2", "--branch", "--untracked-files=all"), git(dir, "rev-list", "--count", "HEAD", "--not", "--remotes")]);
  const out = good(status), count = re => out.match(re)?.length || 0, branch = out.match(/^# branch\.head (.*)$/m)[1];
  return { branch: branch === "(detached)" ? null : branch, tracked: count(/^[12u] /gm), untracked: count(/^\? /gm), unpushed: /^# branch\.oid \(initial\)$/m.test(out) ? 0 : Number(str(good(ahead).trim())) };
}
async function vera() {
  const own = parse(ownVersion()), values = { version: is(own).join("."), channel: URL_DEFAULT.includes("/canary/") ? "canary" : "stable" };
  if (process.env.VERA_UPDATE_CHECK === "0") throw new Unread("VERA_UPDATE_CHECK=0 turns the lookup off", values);
  const top = parse(await latest(process.env.VERA_CANARY_LATEST_URL || URL_DEFAULT, left()));
  if (!top) throw new Unread(SANDBOXED ? HIDDEN : "GitHub did not give it", values);
  return { ...values, newer: newer(top, own) ? top.join(".") : null };
}

async function main() {
  const at = new Date().toISOString(), orca = run("orca", ["agent", "installed", "--json"]), alone = { // at once: finding the repo can take two calls that hang
    agents: fact(["whether Claude Code is signed in", "claude", () => agent(orca, "claude", ["auth", "status"], claude)], ["whether Codex is signed in", "codex", () => agent(orca, "codex", ["login", "status"], codex)]),
    folder: fact(["the working folder", "git", folder]), vera: fact(["the newest version", "the VERSION file", vera]),
  };
  const repo = await repoOf(), { host, owner, name } = repo;
  let barred = repo instanceof Unread ? repo : null, env = ENV; // barred: why gh is not asked at all
  if (user && !barred) {
    const r = await run("gh", ["auth", "token", "--hostname", host, "--user", user], TOKENLESS), token = r.status === 0 && r.out.trim();
    if (token) env = { ...TOKENLESS, [host === "github.com" || host.endsWith(".ghe.com") ? "GH_TOKEN" : "GH_ENTERPRISE_TOKEN"]: token };
    else try { good(r); is(token); } catch (e) { barred = r.absent || r.hung || SANDBOXED ? e : new Unread(`gh gave no login of the account ${user}`); }
  }
  const gh = async (...a) => { if (barred) throw barred; return run("gh", ["api", "--hostname", host, ...a], env); };
  const rest = p => gh(`repos/${owner}/${name}${p}`), gone = r => r.status === 1 && /HTTP 40[49]/.test(r.err); // 409: a repository with no commit
  const graph = (also, vars, body, ...more) => gh("graphql", "-f", `query=query($o:String!,$n:String!${vars}){${also}repository(owner:$o,name:$n){${body}}}`, "-f", `o=${owner}`, "-f", `n=${name}`, ...more);

  // The default branch comes from the first of two answers, so that neither fact goes down with the other's call.
  const who = graph("viewer{login} ", "", "viewerPermission defaultBranchRef{name}"), seen = rest("").then(r => str(json(r).default_branch));
  const named = base ? Promise.resolve(base) : Promise.any([seen, who.then(r => str(json(r).data.repository.defaultBranchRef.name))]).catch(e => { throw e.errors[0]; });
  const ref = named.then(b => b.split("/").map(encodeURIComponent).join("/"));
  // A 404 says "no such branch" only of a repo this account sees.
  const there = ref.then(async b => { const r = await rest(`/git/ref/heads/${b}`); return gone(r) ? !(await seen) : !!str(json(r).ref); });
  for (const p of [who, seen, named, ref, there]) p.catch(() => {}); // each fact that waits for one says why

  async function account() {
    const r = await who, body = r.status === 1 && r.out.startsWith("{") ? JSON.parse(r.out) : {};
    const none = body.errors && body.errors.every(e => e.type === "NOT_FOUND"), { viewer, repository } = none ? body.data : json(r).data;
    return { login: str(viewer.login), right: none ? "none" : str(RIGHTS[repository.viewerPermission]) };
  }
  async function head() {
    const r = await rest(`/commits?per_page=1&sha=${encodeURIComponent(`refs/heads/${await named}`)}`);
    if (gone(r) && !(await there)) return { sha: null, short: null, subject: null, pr: null, at: null };
    const [{ sha, commit }] = json(r), subject = str(commit.message).split("\n")[0], pr = subject.match(/\(#(\d+)\)\s*$|^Merge pull request #(\d+) /);
    return { sha: str(sha), short: sha.slice(0, 7), subject, pr: pr ? Number(pr[1] || pr[2]) : null, at: str(commit.committer.date) };
  }
  async function required() {
    const b = await ref, [rules, classic] = await Promise.all([rest(`/rules/branches/${b}?per_page=${RULES}`), rest(`/branches/${b}`)]);
    if (gone(classic) && !(await there)) throw new Unread("the start branch is not on GitHub");
    const all = /HTTP 403/.test(rules.err) && /Upgrade to GitHub/.test(rules.err) ? [] : json(rules); // a plan without rulesets has none
    if (is(Array.isArray(all)) && all.length >= RULES) throw new Unread(`more than ${RULES - 1} rules hold for the branch`);
    const { enforcement_level: level, contexts } = json(classic).protection.required_status_checks;
    const names = all.flatMap(r => r.type === "required_status_checks" ? r.parameters.required_status_checks.map(c => c.context) : r.type === "workflows" ? r.parameters.workflows.map(w => w.path) : []);
    return { required: [...new Set([...names, ...(is(Array.isArray(contexts)) && level !== "off" ? contexts : [])].map(str))] };
  }
  async function workflows() {
    const { object } = json(await graph("", ",$e:String!", "object(expression:$e){... on Tree{entries{name object{... on Blob{text isTruncated}}}}}", "-f", `e=refs/heads/${await named}:.github/workflows`)).data.repository;
    return { workflows: object === null ? [] : object.entries.filter(e => /\.ya?ml$/.test(e.name)).filter(e => is(e.object.isTruncated === false) && forPulls(str(e.object.text))).map(e => e.name) };
  }
  async function lastRun() { // GitHub gives a fork's runs too, when the fork's branch has the same name
    const { workflow_runs: runs, total_count: total } = json(await rest(`/actions/runs?branch=${encodeURIComponent(await named)}&status=completed&per_page=${RUNS}`));
    const own = runs.find(r => r.head_repository?.id === r.repository.id);
    if (!own && total > runs.length) throw new Unread(`the ${RUNS} newest runs are of forks`);
    return { lastRun: own ? { name: str(own.name), conclusion: str(own.conclusion), at: str(own.updated_at) } : null };
  }
  async function pullRequests() {
    const { totalCount, nodes } = json(await graph("", ",$b:String!", `pullRequests(states:OPEN,baseRefName:$b,first:${PRS},orderBy:{field:CREATED_AT,direction:DESC}){totalCount nodes{number title author{login} headRefName changedFiles files(first:${FILES}){nodes{path}}}}`, "-f", `b=${await named}`)).data.repository.pullRequests;
    const list = nodes.map(p => { const files = (p.files?.nodes || []).map(f => str(f.path)); return { number: is(p.number), title: str(p.title), author: p.author?.login || "ghost", branch: str(p.headRefName), files, filesCut: p.changedFiles > files.length }; });
    return { count: is(Number.isInteger(totalCount)) && totalCount, cut: totalCount > list.length, limit: PRS, list };
  }
  const reads = {
    account: fact(["the GitHub account", "gh", account]),
    agents: alone.agents,
    startBranch: fact(["the start branch", "gh", async () => ({ name: await named, exists: await there })]),
    head: fact(["the newest commit", "gh", head]), folder: alone.folder,
    ci: fact(["the required checks", "gh", required], ["the workflows", "gh", workflows], ["the newest run", "gh", lastRun]),
    pullRequests: fact(["the open pull requests", "gh", pullRequests]), vera: alone.vera,
  };
  const facts = await Promise.all(Object.entries(reads).map(async ([k, read]) => [k, await read]));
  process.stdout.write(`${JSON.stringify({ form: 1, at, ...Object.fromEntries(facts) }, null, 1)}\n`, () => { live.forEach(kill); process.exit(0); }); // the slower of two sources can still run
}
main();
