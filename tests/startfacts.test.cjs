"use strict";
// Keeps true: startfacts.cjs prints, in both channels, the eight facts a hub starts from, each as its source says at that moment, and
// says of a fact it could not read that it could not, and why. Nothing here asks GitHub or a real agent: gh, orca, claude, codex and ssh
// are stand-ins, first and alone on PATH beside the real git, the repository is the test's own, and the newest version comes from a local server.
require("./git-env.cjs");
const { test, before, after } = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const http = require("node:http");
const { execFile, execFileSync } = require("node:child_process");
const { until } = require("./helpers.cjs");

const GIT = execFileSync("/bin/sh", ["-c", "command -v git"], { encoding: "utf8" }).trim();
const SHA = "a1b2c3d4".repeat(5), FACTS = ["account", "agents", "startBranch", "head", "folder", "ci", "pullRequests", "vera"];
const NO_LOGIN = '*"auth token"*) echo "no oauth token found for that host" >&2; exit 1 ;;'; // what gh says of a host it has no login for
const say = value => `/bin/cat <<'EOT'\n${typeof value === "string" ? value : JSON.stringify(value)}\nEOT`;
const text = body => ({ name: "", object: { text: body, isTruncated: false } }), repository = value => ({ data: { repository: value } });
const pull = (number, files = ["a.js"], more = {}) => ({ number, title: `Change ${number}`, author: { login: "kim" }, headRefName: `b${number}`, changedFiles: files.length, files: { nodes: files.map(f => ({ path: f })) }, ...more });
const runOf = (name, conclusion, more = {}) => ({ name, conclusion, updated_at: "2027-01-01T01:00:00Z", repository: { id: 1 }, head_repository: { id: 1 }, ...more });
// What gh is asked, by the end or a word of its arguments, and what it answers.
const GH = {
  account: ["*viewer*", say({ data: { viewer: { login: "octo" }, repository: { viewerPermission: "WRITE", defaultBranchRef: { name: "main" } } } })],
  repo: ['*" repos/acme/app"', say({ default_branch: "main" })],
  ref: ['*"/git/ref/heads/"*', say({ ref: "refs/heads/main", object: { sha: SHA } })],
  head: ['*"/commits?"*', say([{ sha: SHA, commit: { message: "Keep the total (#38)\n\nMore.", committer: { date: "2027-01-01T00:00:00Z" } } }])],
  rules: ['*"/rules/branches/"*', say([{ type: "deletion" }, { type: "required_status_checks", parameters: { required_status_checks: [{ context: "test" }] } }, { type: "workflows", parameters: { workflows: [{ path: "audit.yml" }] } }])],
  classic: ['*"/branches/"*', say({ protection: { enabled: true, required_status_checks: { enforcement_level: "everyone", contexts: ["lint", "test"] } } })],
  workflows: ['*" e=refs/heads/main:.github/workflows"*', say(repository({ object: { entries: [{ ...text("on:\n  pull_request:\n  push:\n"), name: "ci.yml" }, { ...text("on: push # not pull_request\njobs: {}\n"), name: "ship.yml" },
    { ...text("'on': [push, pull_request]\n"), name: "list.yaml" }, { ...text("on:\n- push\n- pull_request_target\n"), name: "rows.yml" }, { ...text("on: pull_request_review\nenv:\n  pull_request: 1\n"), name: "review.yml" }, { ...text("on: pull_request"), name: "README.md" },
    ...["on:\n  workflow_dispatch:\n    inputs:\n      pull_request:\n        type: string\n", "on:\n  workflow_call:\n    inputs: { pull_request: { type: string } }\n", "on:\n  push:\n    branches: [main, pull_request]\n", "on: { push: { branches: [main, pull_request] } }\n"].map((on, i) => ({ ...text(on), name: `not${i}.yml` })),
    ...["on: { push: { branches: [main] }, pull_request: {} }\n", "on:\n  [push,\n   pull_request]\njobs: {}\n"].map((on, i) => ({ ...text(on), name: `flow${i}.yml` }))] } }))],
  runs: ['*"/actions/runs?"*', say({ total_count: 2, workflow_runs: [runOf("fork", "failure", { head_repository: { id: 2 } }), runOf("ci", "success")] })],
  pulls: ["*pullRequests*", say(repository({ pullRequests: { totalCount: 2, nodes: [pull(41), pull(40, ["b.js", "c d.js"], { author: null })] } }))],
};
const TOOLS = { git: `exec '${GIT}' "$@"`, orca: say({ ok: true, result: { agents: [{ id: "claude" }, { id: "codex" }] } }), claude: say({ loggedIn: true, email: "me@private.example", orgName: "Secret Org" }), codex: "echo 'Logged in using an API key - sk-secret' >&2" };
// A tool that fails, with what no line may repeat on both of its streams, one that answers in other forms, and one that hangs with a child of its own.
const FAILS = "echo 'me@private.example of Secret Org, gho_secret'; echo 'X-Token: gho_secret of me@private.example, Secret Org' >&2; exit 1", HANGS = "/bin/sleep 50; exit 1";
const FORMS = [say({}), say("me@private.example, Secret Org, gho_secret"), say("null"), "exit 0"], http4 = (code, words) => `echo '{"message":"${words}"}'; echo 'gh: ${words} (HTTP ${code})' >&2; exit 1`;
const WELL = {
  account: { ok: true, login: "octo", right: "write" },
  agents: { ok: true, claude: { installed: true, signedIn: true }, codex: { installed: true, signedIn: true } },
  startBranch: { ok: true, name: "main", exists: true },
  head: { ok: true, sha: SHA, short: "a1b2c3d", subject: "Keep the total (#38)", pr: 38, at: "2027-01-01T00:00:00Z" },
  folder: { ok: true, branch: "mine", tracked: 1, untracked: 2, unpushed: 1 },
  ci: { ok: true, required: ["test", "audit.yml", "lint"], workflows: ["ci.yml", "list.yaml", "rows.yml", "flow0.yml", "flow1.yml"], lastRun: { name: "ci", conclusion: "success", at: "2027-01-01T01:00:00Z" } },
  pullRequests: { ok: true, count: 2, cut: false, limit: 50, list: [{ number: 41, title: "Change 41", author: "kim", branch: "b41", files: ["a.js"], filesCut: false }, { number: 40, title: "Change 40", author: "ghost", branch: "b40", files: ["b.js", "c d.js"], filesCut: false }] },
};

let dir, repo, url, server, made = 0;
const git = (...a) => execFileSync(GIT, ["-C", repo, "-c", "user.name=t", "-c", "user.email=t@example.invalid", ...a], { encoding: "utf8", env: { PATH: process.env.PATH, HOME: dir } }).trim();
const write = (name, body) => fs.writeFileSync(path.join(repo, name), body);
before(async () => {
  dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "startfacts-")));
  repo = path.join(dir, "my app");
  fs.mkdirSync(repo);
  git("init", "-q", "-b", "mine");
  write("kept.txt", "1"); git("add", "."); git("commit", "-qm", "one"); git("update-ref", "refs/remotes/origin/main", "HEAD");
  write("more.txt", "1"); git("add", "."); git("commit", "-qm", "two");
  write("kept.txt", "2"); write("new one.txt", ""); fs.mkdirSync(path.join(repo, "n")); write("n/two.txt", "");
  git("remote", "add", "origin", "https://github.com/acme/app.git");
  git("worktree", "add", "-q", "--detach", path.join(dir, "work tree"));
  server = http.createServer((q, r) => q.url === "/hangs" || r.end(JSON.stringify({ version: q.url.slice(1) })));
  await new Promise(ready => server.listen(0, "127.0.0.1", ready));
  url = `http://127.0.0.1:${server.address().port}/`;
});
after(() => { server.closeAllConnections(); server.close(); fs.rmSync(dir, { recursive: true, force: true }); });

for (const [channel, folder] of [["stable", "skills/hub"], ["canary", "canary/skills/hub"]]) {
  const SCRIPT = path.join(__dirname, "..", folder, "scripts", "startfacts.cjs"), OWN = fs.readFileSync(path.join(__dirname, "..", folder, "VERSION"), "utf8").trim();
  const well = { ...WELL, vera: { ok: true, version: OWN, channel, newer: null } };
  // Runs the script with the stand-ins, some of them replaced: `gh` by the name of a call above, a tool by its own; null leaves it out.
  function facts({ gh = {}, args = [repo], env = {}, ...tools } = {}) {
    const bin = path.join(dir, `bin${++made}`), calls = Object.entries(GH).map(([name, [match, body]]) => `${match}) ${gh && gh[name] || body}\n;;`);
    fs.mkdirSync(bin);
    for (const [name, body] of Object.entries({ ...TOOLS, gh: gh && `case "$*" in\n${gh.first || NO_LOGIN}\n${calls.join("\n")}\n*) exit 9 ;; esac`, ...tools })) if (body !== null) fs.writeFileSync(path.join(bin, name), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
    const latest = `${url}${OWN}`;
    return new Promise(done => execFile(process.execPath, [SCRIPT, ...args], { env: { PATH: bin, HOME: dir, VERA_LATEST_URL: latest, VERA_CANARY_LATEST_URL: latest, ...env }, timeout: 40000 }, (e, stdout, stderr) => {
      let json = {};
      assert.doesNotMatch(stdout + stderr, /private\.example|Secret Org|secret/i);
      try { json = JSON.parse(stdout); } catch {}
      done({ code: e ? e.code : 0, stdout, stderr, json });
    }));
  }

  test(`${channel}: a wrong use, no git repository, and no GitHub remote end with exit 2 and one line`, async () => {
    const other = path.join(dir, `other ${channel}`), cases = [[], ["--base"], [repo, "more"], [repo, "--level", "low"], [repo, "--gh-user", "-x"], [repo, "--base", "--all"], [dir], [path.join(dir, "gone")], [other]];
    execFileSync(GIT, ["init", "-q", other]);
    execFileSync(GIT, ["-C", other, "remote", "add", "origin", "https://gitlab.com/acme/app.git"]);
    for (const args of cases) {
      const r = await facts({ args });
      assert.deepEqual([r.code, r.stderr], [2, ""], args.join(" "));
      assert.match(r.stdout, /^cannot check: .+\n$/, args.join(" "));
    }
  });

  test(`${channel}: the form has its number, its time and one key for each fact`, async () => {
    const { code, json, stderr } = await facts();
    assert.deepEqual([code, stderr, Object.keys(json)], [0, "", ["form", "at", ...FACTS]]);
    assert.ok(json.form === 1 && Math.abs(Date.now() - Date.parse(json.at)) < 60000);
  });
  let runs; // the same two runs for each fact: from the main checkout and from a linked worktree
  for (const name of FACTS) test(`${channel}: ${name} is read well, from a linked worktree too`, async () => {
    for (const r of await (runs ??= Promise.all([repo, path.join(dir, "work tree")].map(at => facts({ args: [at] }))))) assert.deepEqual(r.json[name], well[name]);
  });

  // Runs with `over` and holds that exactly the facts in `bad` could not be read, each for its reason, and that every other one is as before.
  async function harmed(over, bad, label) {
    const r = await facts(over);
    assert.deepEqual([r.code, r.stderr], [0, ""], label);
    for (const name of FACTS) {
      if (!bad[name]) assert.deepEqual(r.json[name], well[name], `${label}: ${name}`);
      else assert.ok(r.json[name].ok === false && bad[name].test(r.json[name].why) && /^.{10,200}$/.test(r.json[name].why), `${label}: ${name}: ${JSON.stringify(r.json[name])}`);
    }
    return r.json;
  }
  const OF = { account: "account", ref: "startBranch", head: "head", rules: "ci", classic: "ci", workflows: "ci", runs: "ci", pulls: "pullRequests" };
  for (const [call, fact] of Object.entries(OF)) test(`${channel}: a failed or unknown answer about ${call} is told as such and harms ${fact} alone`, () => Promise.all([
    harmed({ gh: { [call]: FAILS } }, { [fact]: /gh failed$/ }, "fails"), ...FORMS.map(form => harmed({ gh: { [call]: form } }, { [fact]: /gh answered in a form this script does not know$/ }, form))]));
  test(`${channel}: a tool that is missing, fails or answers in another form harms only the facts that need it`, async () => {
    const all = why => Object.fromEntries(["account", "startBranch", "head", "ci", "pullRequests"].map(f => [f, why])), none = { installed: false, signedIn: false };
    await Promise.all([harmed({ gh: null }, all(/gh is not installed$/), "no gh"), harmed({ git: null }, { ...all(/git is not installed$/), folder: /git is not installed$/ }, "no git"), harmed({ git: FAILS }, { ...all(/git failed$/), folder: /git failed$/ }, "git fails"),
      harmed({ gh: { repo: FAILS } }, {}, "the default branch has a second source"), harmed({ gh: { repo: FAILS, account: FAILS } }, all(/gh failed$/), "no default branch"), harmed({ orca: null }, {}, "no Orca"),
      ...[FAILS, ...FORMS].flatMap(body => [harmed({ claude: body }, { agents: /^whether Claude Code is signed in could not be read: claude (failed|answered)/ }, `claude ${body}`), harmed({ codex: body }, { agents: /^whether Codex is signed in .*: codex (failed|answered)/ }, `codex ${body}`), harmed({ orca: body }, {}, `orca ${body}`)]),
      harmed({ env: { VERA_LATEST_URL: `${url}x`, VERA_CANARY_LATEST_URL: `${url}x` } }, { vera: /^the newest version could not be read/ }, "no newest version"), harmed({ env: { VERA_UPDATE_CHECK: "0" } }, { vera: /VERA_UPDATE_CHECK=0/ }, "lookup off"),
      harmed({ gh: { ref: http4(401, "Bad credentials") } }, { startBranch: /GitHub refused the login of gh$/ }, "401"), harmed({ gh: { rules: http4(403, "API rate limit exceeded") } }, { ci: /rate limit/ }, "limit"), harmed({ gh: { head: "exit 4" } }, { head: /gh is not logged in$/ }, "exit 4")]);
    const agents = async over => (await facts(over)).json.agents;
    assert.deepEqual(await agents({ orca: null, claude: null, codex: "echo 'Not logged in' >&2; exit 1" }), { ok: true, claude: none, codex: { installed: true, signedIn: false } });
    assert.deepEqual(await agents({ orca: say({ result: { agents: [{ id: "claude" }] } }), claude: `${say({ loggedIn: false })}\nexit 1` }), { ok: true, claude: { installed: true, signedIn: false }, codex: none });
    assert.match((await agents({ orca: FAILS, claude: null })).why, /Claude Code .*: orca did not say/);
    const { ok, claude, codex } = await agents({ claude: null });
    assert.deepEqual([ok, claude, codex], [false, { installed: true }, { installed: true, signedIn: true }]);
    assert.equal((await facts({ env: { VERA_LATEST_URL: `${url}99.0.0`, VERA_CANARY_LATEST_URL: `${url}99.0.0` } })).json.vera.newer, "99.0.0");
  });

  test(`${channel}: what is not there is a fact, and never what a failed call says`, async () => {
    const empty = path.join(dir, `empty ${channel}`), one = (...a) => execFileSync(GIT, ["-C", empty, "-c", "user.name=t", "-c", "user.email=t@example.invalid", ...a]);
    execFileSync(GIT, ["init", "-q", "-b", "new", empty]); one("remote", "add", "origin", "git@github.com:acme/app.git");
    const bare = http4(409, "Git Repository is empty."), off = { ref: bare, head: bare, classic: say({ protection: { enabled: false, required_status_checks: { enforcement_level: "off", contexts: ["old"] } } }), workflows: say(repository({ object: null })), runs: say({ total_count: 0, workflow_runs: [] }), pulls: say(repository({ pullRequests: { totalCount: 0, nodes: [] } })) };
    for (const rules of [say([]), http4(403, "Upgrade to GitHub Pro or make this repository public to enable this feature.")]) {
      const { json } = await facts({ args: [empty], gh: { ...off, rules } });
      assert.deepEqual([json.ci, json.pullRequests], [{ ok: true, required: [], workflows: [], lastRun: null }, { ok: true, count: 0, cut: false, limit: 50, list: [] }]);
      assert.deepEqual([json.startBranch.exists, json.head.sha], [false, null]);
      assert.deepEqual(json.folder, { ok: true, branch: "new", tracked: 0, untracked: 0, unpushed: 0 });
    }
    one("commit", "-q", "--allow-empty", "-m", "one"); one("checkout", "-q", "--detach");
    assert.deepEqual((await facts({ args: [empty] })).json.folder, { ok: true, branch: null, tracked: 0, untracked: 0, unpushed: 1 });
    const gone = (await facts({ args: [repo, "--base", "gone/x"], gh: { ref: http4(404, "Not Found"), head: http4(404, "Not Found"), classic: http4(404, "Branch not found") } })).json;
    assert.deepEqual([gone.startBranch, gone.head.ok, gone.head.sha, gone.ci.required], [{ ok: true, name: "gone/x", exists: false }, true, null, undefined]);
    assert.match(gone.ci.why, /the start branch is not on GitHub/);
    one("config", "core.bare", "true");
    assert.deepEqual((await facts({ args: [empty] })).json.folder, { ok: true, bare: true });
    const hidden = say({ data: { viewer: { login: "octo" }, repository: null }, errors: [{ type: "NOT_FOUND" }] }) + "\nexit 1", unseen = await facts({ args: [repo, "--base", "main"], gh: { account: hidden, repo: http4(404, "Not Found"), ref: http4(404, "Not Found") } });
    assert.deepEqual([unseen.json.account, unseen.json.startBranch.ok], [{ ok: true, login: "octo", right: "none" }, false]);
  });

  test(`${channel}: a list that is not whole says so, and its count stays true`, async () => {
    const { json } = await facts({ gh: { pulls: say(repository({ pullRequests: { totalCount: 60, nodes: [pull(9, ["a"], { changedFiles: 3 }), pull(8, [], { changedFiles: 4000, files: null })] } })) } });
    assert.deepEqual([json.pullRequests.count, json.pullRequests.cut, json.pullRequests.list.map(p => p.filesCut)], [60, true, [true, true]]);
    await harmed({ gh: { rules: say(Array(100).fill({ type: "deletion" })) } }, { ci: /more than 99 rules/ }, "a full page of rules");
    await harmed({ gh: { runs: say({ total_count: 50, workflow_runs: [runOf("fork", "failure", { head_repository: null })] }) } }, { ci: /newest runs are of forks/ }, "runs of forks");
  });

  test(`${channel}: it asks as the named account, knows GitHub behind an ssh name and on a host of gh's, and says when Codex's sandbox is in the way`, async () => {
    const as = `case "$GH_TOKEN" in gho_secret) ${GH.account[1].replace("octo", "second")}\n;; *) exit 1 ;; esac`, token = '*"auth token --hostname github.com --user second"*) echo gho_secret ;;', named = { args: [repo, "--gh-user", "second"], env: { GH_TOKEN: "gho_other" } };
    assert.equal((await facts({ ...named, gh: { account: as, first: token } })).json.account.login, "second");
    assert.match((await facts({ ...named, gh: { first: '*"auth token"*) exit 1 ;;' } })).json.account.why, /gh gave no login of the account second$/);
    const other = path.join(dir, `ssh ${channel}`);
    for (const [remote, code, over] of [["git@github.com-work:acme/app.git", 0, { ssh: "echo hostname github.com" }], ["https://git.corp.example/acme/app.git", 0, { gh: { first: '*"auth token --hostname git.corp.example") echo gho_secret ;;' } }], ["https://acme.ghe.com/acme/app.git", 0, {}], ["https://git.corp.example/acme/app.git", 2, {}]]) {
      execFileSync(GIT, ["init", "-q", other]); execFileSync(GIT, ["-C", other, "config", "remote.origin.url", remote]);
      const r = await facts({ args: [other], ...over });
      assert.deepEqual([r.code, r.json.account?.ok], [code, code ? undefined : true], remote);
    }
    execFileSync(GIT, ["-C", other, "config", "remote.origin.url", "https://github.com/acme/app.git"]); execFileSync(GIT, ["-C", other, "config", "remote.origin.partialclonefilter", "blob:none"]);
    assert.equal((await facts({ args: [other] })).json.account?.ok, true, "a partial clone");
    // Whether a host is GitHub's cannot be told: that is no "not on GitHub", and what needs no gh is read all the same.
    execFileSync(GIT, ["-C", other, "config", "remote.origin.url", "git@git.corp.example:acme/app.git"]);
    const box = { CODEX_SANDBOX: "seatbelt" }, short = { STARTFACTS_TIMEOUT_MS: "3000" }, no = { gh: { first: NO_LOGIN } }, hangs = { gh: { first: `*) ${HANGS} ;;` } }, named2 = "echo hostname git.corp.example";
    await Promise.all([[{ gh: null, ssh: named2 }, /gh is not installed$/], [{ ...hangs, env: short, ssh: named2 }, /gh did not answer/], [{ gh: { first: `*) ${FAILS} ;;` }, ssh: named2 }, /gh failed$/], [{ ...no, env: box, ssh: named2 }, /inside Codex's sandbox/],
      [no, /ssh is not installed$/], [{ ...no, ssh: HANGS, env: short }, /ssh did not answer/], [{ ...hangs, ssh: HANGS, env: short }, /did not answer/]].map(async ([over, why]) => {
      const { code, json } = await facts({ args: [other], ...over });
      assert.deepEqual([code, FACTS.filter(f => json[f]?.ok)], [0, ["agents", "folder", "vera"]], String(why));
      for (const f of ["account", "startBranch", "head", "ci", "pullRequests"]) assert.match(json[f].why, why);
    }));
    // Two remotes, as a fork's clone has: the second is taken only once the first was answered as not on GitHub, never for one nobody could look up.
    execFileSync(GIT, ["-C", other, "remote", "add", "upstream", "https://github.com/upstream/app.git"]);
    const asked = path.join(dir, `asked ${channel}`), log = first => ({ gh: { first: `*/upstream/app*|*" o=upstream "*) echo "$*" >> '${asked}'; exit 9 ;;\n${first}` } });
    for (const over of [{ ssh: "exit 255" }, { ssh: named2, gh: FAILS }]) {
      const { json } = await facts({ args: [other], ...over, ...log(over.gh ? `*"auth token"*) ${FAILS} ;;` : NO_LOGIN) });
      assert.deepEqual([FACTS.filter(f => json[f]?.ok), fs.existsSync(asked)], [["agents", "folder", "vera"], false], JSON.stringify(over));
      assert.match(json.account.why, over.gh ? /gh failed$/ : /ssh failed$/);
    }
    await facts({ args: [other], ssh: named2, ...log(NO_LOGIN) });
    assert.match(fs.readFileSync(asked, "utf8"), /repos\/upstream\/app/);
    const sandboxed = { env: { CODEX_SANDBOX: "seatbelt" } };
    await harmed({ ...sandboxed, gh: { head: FAILS } }, { head: /inside Codex's sandbox/ }, "gh in the sandbox");
    await harmed({ ...sandboxed, claude: say({ loggedIn: false }) }, { agents: /inside Codex's sandbox/ }, "a sign-in the sandbox may hide");
  });

  test(`${channel}: a run changes nothing in the clone`, async () => {
    fs.writeFileSync(path.join(dir, "watch"), `#!/bin/sh\n: > '${repo}/.git/watched'\n`, { mode: 0o755 });
    git("config", "core.fsmonitor", path.join(dir, "watch")); fs.utimesSync(path.join(repo, "more.txt"), 1, 1); // status would now write the index anew
    const all = () => fs.readdirSync(repo, { recursive: true }).sort().map(f => path.join(repo, f)).map(f => `${f} ${fs.statSync(f).mtimeMs} ${fs.statSync(f).isFile() && fs.readFileSync(f, "hex")}`), was = all();
    assert.equal((await facts()).json.folder.ok, true);
    assert.deepEqual(all(), was);
    git("config", "--unset", "core.fsmonitor");
  });

  test(`${channel}: a tool that hangs harms its own facts, and all of them together end in time`, async () => {
    const short = { STARTFACTS_TIMEOUT_MS: "3000" }, hung = /did not answer within 3 seconds$/;
    await Promise.all([harmed({ env: short, gh: { runs: HANGS } }, { ci: hung }, "gh"), harmed({ env: short, codex: HANGS }, { agents: hung }, "codex"), harmed({ env: short, orca: HANGS }, {}, "orca")]);
    // What a tool started ends too: at the limit, when the script stops before it reads, and when every fact is there before the tool is done.
    for (const [at, args, code] of [["limit", [repo], 0], ["stop", [dir], 2], ["end", [repo], 0]]) {
      const file = path.join(dir, `pid ${channel} ${at}`), slow = `/bin/sleep 50 & echo $! > '${file}'; wait`, first = `until [ -s '${file}' ]; do /bin/sleep 0.1; done\n`;
      const r = await facts({ args, env: at === "end" ? {} : short, ...(at === "end" ? { gh: { repo: slow, runs: first + GH.runs[1] } } : { codex: slow, git: (at === "stop" ? first : "") + TOOLS.git }) }), pid = Number(fs.readFileSync(file, "utf8"));
      assert.deepEqual([r.code, at !== "end" || FACTS.every(f => r.json[f].ok)], [code, true], at);
      await until(`the end of the tool's child (${at})`, () => { try { return !process.kill(pid, 0); } catch { return true; } }, 5000);
    }
    const tools = Object.fromEntries(["git", "orca", "claude", "codex", "ssh"].map(t => [t, HANGS])), env = { VERA_LATEST_URL: `${url}hangs`, VERA_CANARY_LATEST_URL: `${url}hangs` }, from = Date.now();
    await Promise.all([{}, { git: TOOLS.git }, { git: TOOLS.git, args: [repo, "--gh-user", "second"] }].map(async over => {
      const { code, json } = await facts({ ...tools, env, gh: { first: `*) ${HANGS} ;;` }, ...over });
      assert.deepEqual([code, FACTS.filter(f => json[f]?.ok !== false)], [0, over.git ? ["folder"] : []]);
    }));
    assert.ok(Date.now() - from < 16000, `${Date.now() - from} ms`);
  });
}
