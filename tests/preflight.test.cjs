require("./git-env.cjs");
const { test } = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { SHOW, COLOURED } = require("./helpers.cjs");

const SCRIPT = path.join(__dirname, "..", "skills", "hub", "scripts", "preflight.cjs");

const OK = {
  git: 'echo "git version 2.40.0"',
  orca: [
    'case "$1 $2" in',
    '  "--version ") echo "1.4.256" ;;',
    '  "repo list") echo "[]" ;;',
    '  "skills get") echo "# orchestration" ;;',
    "  *) exit 2 ;;",
    "esac",
  ].join("\n"),
  gh: gh(),
};

// A stub gh logged in as octo, in a folder whose repo is on github.com. Each part is the shell code that answers one
// command, so a test replaces only what it is about. Like the gh of Ubuntu 22.04 (2.4.0), it does not know --active.
function gh(parts = {}) {
  const p = {
    auth: 'echo "  ✓ Logged in to github.com account octo (keyring)"',
    repo: 'echo "https://github.com/acme/app"',
    user: 'case " $* " in *" --hostname github.com "*) echo octo ;; *) echo "asked another host" >&2; exit 1 ;; esac',
    ...parts,
  };
  return [
    'case " $* " in *" --active "*) echo "unknown flag: --active" >&2; exit 1 ;; esac',
    'case "$1 $2" in',
    `  "auth status") ${p.auth} ;;`,
    `  "repo view") ${p.repo} ;;`,
    `  "api user") ${p.user} ;;`,
    "  *) exit 2 ;;",
    "esac",
  ].join("\n");
}

// Builds a PATH dir of stub executables; a null body leaves that tool out.
function run(overrides = {}, env = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "preflight-"));
  const bodies = { ...OK, ...overrides };
  for (const [name, body] of Object.entries(bodies)) {
    if (body === null) continue;
    const file = path.join(dir, name);
    fs.writeFileSync(file, '#!/bin/sh\n[ "$1" = warm ] && exit\n' + body + "\n");
    fs.chmodSync(file, 0o755);
  }
  // A busy machine can take seconds to first start a new script: pay that here, outside PREFLIGHT_TIMEOUT_MS.
  spawnSync("/bin/sh", ["-c", 'for f in "$0"/*; do "$f" warm & done; wait', dir]);
  const r = spawnSync(process.execPath, [SCRIPT], {
    env: { PATH: dir, ...env },
    encoding: "utf8",
    timeout: 20000,
  });
  fs.rmSync(dir, { recursive: true, force: true });
  return { code: r.status, lines: r.stdout.trim().split("\n").filter(Boolean) };
}

test("all present: one ok line with versions, exit 0", () => {
  const r = run();
  assert.strictEqual(r.code, 0);
  assert.strictEqual(r.lines.length, 1);
  assert.match(r.lines[0], /^ok: orca 1\.4\.256, gh octo, node v\d+\.\d+\.\d+, git 2\.40\.0$/);
});

test("orca absent: names Orca and where to get it", () => {
  const r = run({ orca: null });
  assert.strictEqual(r.code, 1);
  assert.ok(r.lines.some((l) => /^missing: .*Orca.*https:\/\/orca\.dev\b/.test(l)), r.lines.join("\n"));
});

test("orca app closed: tells to open the Orca app", () => {
  const r = run({ orca: 'case "$1 $2" in "repo list") echo "orca: app not running" >&2; exit 1 ;; "skills get") echo x ;; *) echo 1.4.256 ;; esac' });
  assert.strictEqual(r.code, 1);
  assert.ok(r.lines.some((l) => /^missing: .*orca: app not running.*open the Orca app/.test(l)), r.lines.join("\n"));
});

// Codex's sandbox lets no command reach the Orca app or GitHub, so both checks failed there with advice that could not
// help: "open the Orca app if it is closed" and "gh auth login", with Orca open and gh logged in.
test("inside Codex's sandbox: names the sandbox, not Orca or the login, as what to change", () => {
  const blocked = {
    orca: 'case "$1 $2" in "repo list") echo "orca: connect EPERM" >&2; exit 1 ;; "skills get") echo x ;; *) echo 1.4.256 ;; esac',
    gh: "exit 1",
  };
  for (const env of [{ CODEX_SANDBOX: "seatbelt" }, { CODEX_SANDBOX_NETWORK_DISABLED: "1" }]) {
    const r = run(blocked, env);
    assert.strictEqual(r.code, 1);
    assert.deepStrictEqual(r.lines, [
      "missing: Orca does not answer (orca repo list failed: orca: connect EPERM) — this ran inside Codex's sandbox: run it again outside the sandbox",
      "missing: gh cannot check its login — this ran inside Codex's sandbox: run it again outside the sandbox",
    ]);
  }
  // Outside the sandbox the same failures keep their own advice, and a tool that is not installed is named as that in it.
  assert.ok(run(blocked).lines.every((l) => !l.includes("sandbox")));
  assert.match(run({ gh: null }, { CODEX_SANDBOX: "seatbelt" }).lines.join("\n"), /^missing: gh is not installed/);
});

test("orchestration skill missing: names it and the install command", () => {
  const r = run({ orca: 'case "$1 $2" in "skills get") exit 1 ;; *) echo 1.4.256 ;; esac' });
  assert.strictEqual(r.code, 1);
  assert.ok(
    r.lines.some((l) => /^missing: .*orchestration.*orca skills install --skill orchestration/.test(l)),
    r.lines.join("\n"),
  );
});

test("gh absent: install pointer", () => {
  const r = run({ gh: null });
  assert.strictEqual(r.code, 1);
  assert.ok(r.lines.some((l) => /^missing: .*gh.*https:\/\/cli\.github\.com/.test(l)), r.lines.join("\n"));
});

test("gh not logged in: gh auth login", () => {
  const r = run({ gh: 'echo "To get started with GitHub CLI, please run:  gh auth login" >&2; exit 4' });
  assert.strictEqual(r.code, 1);
  assert.ok(r.lines.some((l) => /^missing: .*gh auth login/.test(l)), r.lines.join("\n"));
});

// `gh auth status` exits 1 when any account on any host of gh fails, and waits for a host that does not answer, so a
// hub whose own account worked was stopped with "gh is not logged in".
test("another account or host of gh fails or hangs: ok, with the account the hub uses", () => {
  const others = {
    "another account is revoked": 'printf "github.com\\n  X Failed to log in to github.com account old (keyring)\\n  ✓ Logged in to github.com account octo (keyring)\\n" >&2; exit 1',
    "another host never answers": "exec /bin/sleep 30",
  };
  for (const [name, auth] of Object.entries(others)) {
    const r = run({ gh: gh({ auth }) });
    assert.match(r.lines.join("\n"), /^ok: orca 1\.4\.256, gh octo, /, name);
    assert.strictEqual(r.code, 0, name);
  }
});

test("a repo on another host: the ok line names the account of that host", () => {
  const r = run({ gh: gh({
    repo: 'echo "https://ghe.example.test/acme/app"',
    user: 'case " $* " in *" --hostname ghe.example.test "*) echo octo-work ;; *) echo octo ;; esac',
  }) });
  assert.match(r.lines.join("\n"), /^ok: .*, gh octo-work, /);
});

// A stub's failing answer: these lines on stderr, and the exit code.
const fail = (code, ...lines) => `printf '%s\\n' ${lines.map((l) => `'${l}'`).join(" ")} >&2; exit ${code}`;

// The words are gh's own, from gh 2.4.0 and 2.106.1.
test("the hub's own account cannot do the work: one missing line that names the cause", () => {
  const login = /^missing: gh is not logged in to github\.com — run: gh auth login --hostname github\.com$/;
  const remote = /^missing: this folder has no GitHub remote that gh can use \(.+\) — /;
  // `gh auth switch` is only in gh 2.40 and newer, so no line sends the developer to it.
  const access = /^missing: the gh account has no access to this repo \(.+\) — give it access, or see your accounts with: gh auth status; when another one has access, run this again with --gh-user <login>, and write that login as ghUser in the state\.js of a hub that already runs \(references\/start\.md, "Another gh account"\): the hub uses that account without switching gh; or log in to an account that has it: gh auth login$/;
  const app = /^missing: the token gh uses belongs to an app, not to a person — log in as yourself: gh auth login$/;
  const cases = [
    ["no login", { repo: fail(4, "Welcome to GitHub CLI!", "", "To authenticate, please run gh auth login.") }, /^missing: gh is not logged in — run: gh auth login$/],
    ["a revoked login", { repo: fail(1, "HTTP 401: Bad credentials (https://api.github.com/graphql)", "Try authenticating with:  gh auth login") }, login],
    ["a revoked login on another host", { repo: fail(1, "HTTP 401: Bad credentials (https://ghe.example.test/api/graphql)") }, /^missing: gh is not logged in to ghe\.example\.test — run: gh auth login --hostname ghe\.example\.test$/],
    ["a login refused at the second question", { user: fail(1, "gh: Bad credentials (HTTP 401)") }, login],
    ["no remote", { repo: fail(1, "no git remotes found") }, remote],
    ["a remote on another host", { repo: fail(1, "none of the git remotes configured for this repository point to a known GitHub host. To tell gh about a new GitHub host, please use gh auth login") }, remote],
    ["no repo", { repo: fail(1, "failed to run git: fatal: not a git repository (or any of the parent directories): .git") }, remote],
    ["no repo, in an older gh", { repo: fail(1, "fatal: not a git repository (or any of the parent directories): .git", "git: exit status 128") }, remote],
    ["a repo git does not trust", { repo: fail(1, "failed to run git: fatal: detected dubious ownership in repository at /w/app") }, remote],
    ["a repo it cannot see", { repo: fail(1, "GraphQL: Could not resolve to a Repository with the name acme/app. (repository)") }, access],
    ["single sign-on", { repo: fail(1, "GraphQL: Resource protected by organization SAML enforcement. You must grant your token access. (repository)") }, access],
    ["a token for other repos", { repo: fail(1, "GraphQL: Resource not accessible by personal access token (repository)") }, access],
    ["GitHub is down", { repo: fail(1, "HTTP 502: Server Error (https://api.github.com/graphql)") }, /^missing: gh could not ask GitHub \(HTTP 502: Server Error .+\) — run: gh repo view$/],
    ["a token without a user", { user: fail(1, "gh: Resource not accessible by integration (HTTP 403)") }, app],
    ["an app's token that cannot see the repo", { repo: fail(1, "GraphQL: Resource not accessible by integration (repository)") }, app],
    ["GitHub is down at the second question", { user: fail(1, "gh: Server Error (HTTP 502)") }, /^missing: gh could not ask GitHub \(gh: Server Error .+\) — run: gh api user --hostname github\.com$/],
    ["no words at all", { repo: "exit 1" }, /^missing: gh could not ask GitHub \(it gave no reason\) — run: gh repo view$/],
    ["no answer to the first question", { repo: "exec /bin/sleep 30" }, /^missing: gh did not answer within 1500 ms — .*gh repo view$/],
    ["no answer to the second question", { user: "exec /bin/sleep 30" }, /^missing: gh did not answer within 1500 ms — .*gh api user --hostname github\.com$/],
  ];
  for (const [name, parts, line] of cases) {
    const r = run({ gh: gh(parts) }, name.startsWith("no answer") ? { PREFLIGHT_TIMEOUT_MS: "1500" } : {});
    assert.strictEqual(r.lines.length, 1, `${name}: ${r.lines}`);
    assert.match(r.lines[0], line, name);
    assert.strictEqual(r.code, 1, name);
  }
});

// gh uses a token in the environment in place of its login, and then refuses `gh auth login`. The session keeps the
// variable it was started with, so taking it out of a shell profile alone changes nothing for the hub.
test("gh's token comes from the environment: names the variable, never its value, and starts the session again", () => {
  const github = { repo: fail(1, "HTTP 401: Bad credentials (https://api.github.com/graphql)") };
  const other = { repo: fail(1, "HTTP 401: Bad credentials (https://ghe.example.test/api/graphql)") };
  const app = "gh: Resource not accessible by integration (HTTP 403)";
  const again = (names) => `start this session again without ${names} (or with a new token there), then `;
  const refused = (host, name, names = name) => `missing: ${host} refused the token in ${name} — ${again(names)}run: gh auth login --hostname ${host}`;
  const cases = [
    [github, { GH_TOKEN: "hush1", GITHUB_TOKEN: "hush2" }, refused("github.com", "GH_TOKEN", "GH_TOKEN and GITHUB_TOKEN")],
    [github, { GH_TOKEN: "", GITHUB_TOKEN: "hush2" }, refused("github.com", "GITHUB_TOKEN")],
    [{ user: fail(1, "gh: Bad credentials (HTTP 401)") }, { GH_TOKEN: "hush1" }, refused("github.com", "GH_TOKEN")],
    [other, { GH_TOKEN: "hush1", GH_ENTERPRISE_TOKEN: "hush3" }, refused("ghe.example.test", "GH_ENTERPRISE_TOKEN")],
    [other, { GH_TOKEN: "hush1" }, "missing: gh is not logged in to ghe.example.test — run: gh auth login --hostname ghe.example.test"],
    [{ user: fail(1, app) }, { GITHUB_TOKEN: "hush2", GH_ENTERPRISE_TOKEN: "hush3" }, `missing: the token gh uses belongs to an app, not to a person — ${again("GITHUB_TOKEN")}log in as yourself: gh auth login`],
    // The first question fails before the host is known: every variable that is set is named, and none is guessed.
    [{ repo: fail(1, app) }, { GH_TOKEN: "hush1", GH_ENTERPRISE_TOKEN: "hush3" }, `missing: the token gh uses belongs to an app, not to a person — ${again("GH_TOKEN and GH_ENTERPRISE_TOKEN")}log in as yourself: gh auth login`],
    [{ repo: fail(1, "GraphQL: Could not resolve to a Repository with the name acme/app. (repository)") }, { GITHUB_ENTERPRISE_TOKEN: "hush4" }, `missing: the gh account has no access to this repo (GraphQL: Could not resolve to a Repository with the name acme/app. (repository)) — give it access, or see your accounts with: gh auth status; when another one has access, run this again with --gh-user <login>, and write that login as ghUser in the state.js of a hub that already runs (references/start.md, "Another gh account"): the hub uses that account without switching gh; or ${again("GITHUB_ENTERPRISE_TOKEN")}log in to an account that has it: gh auth login`],
  ];
  for (const [parts, env, line] of cases) assert.deepStrictEqual(run({ gh: gh(parts) }, env).lines, [line]);
});

test("what gh said is cut to its first line and holds no token", () => {
  const r = run({ gh: gh({ repo: fail(1, "cannot use gho_abc123, ghs_123_aaa.bbb-c.ddd or github_pat_11A_b2 at https://me:hush@github.com/acme/app", "second line") }) });
  assert.deepStrictEqual(r.lines, ["missing: gh could not ask GitHub (cannot use ***, *** or *** at https://***@github.com/acme/app) — run: gh repo view"]);
});

test("gh's own trace does not take the place of its reason", () => {
  const trace = 'if [ -n "$GH_DEBUG$DEBUG" ]; then echo "[git remote -v]" >&2; fi; ';
  for (const env of [{ GH_DEBUG: "api" }, { DEBUG: "1" }]) {
    const r = run({ gh: gh({ repo: trace + fail(1, "HTTP 502: Server Error (https://api.github.com/graphql)") }) }, env);
    assert.match(r.lines.join("\n"), /^missing: gh could not ask GitHub \(HTTP 502: /);
  }
});

// The real gh leaves the one string that --jq asks for plain. This one colours it too, so the test holds what gh is given.
test("gh gets no variable that makes it colour its answers", () => {
  const colours = SHOW + gh({ repo: 'show echo "https://github.com/acme/app"', user: "show echo octo" }), plain = run();
  for (const env of COLOURED) assert.deepStrictEqual(run({ gh: colours }, env), plain, Object.keys(env)[0]);
});

test("git absent: names git", () => {
  const r = run({ git: null });
  assert.strictEqual(r.code, 1);
  assert.ok(r.lines.some((l) => /^missing: git\b/.test(l)), r.lines.join("\n"));
});

// The merge preflight runs `git merge-tree --write-tree`, which git has since 2.38: on an older one every merge looked
// like a conflict.
test("a git older than 2.38 is refused, with the version found and the one needed", () => {
  for (const version of ["2.37.9", "2.9.5", "1.99.0"]) {
    const r = run({ git: `echo "git version ${version}"` });
    assert.deepStrictEqual(r.lines, [`missing: git ${version} is older than 2.38 — install git 2.38 or newer: https://git-scm.com/downloads`]);
    assert.strictEqual(r.code, 1);
  }
  assert.match(runArgs(["--runtime", "claude-app"], { git: 'echo "git version 2.34.1"' }).out, /^missing: git 2\.34\.1 is older than 2\.38 /);
});

test("git 2.38 and newer pass, with what a build adds to its version, and so does a version that cannot be read", () => {
  const passes = { "2.38.0": "2.38.0", "2.39.5 (Apple Git-154)": "2.39.5", "2.53.0.windows.1": "2.53.0", "2.100.1": "2.100.1", "3.0.0": "3.0.0", "built from source, 1.2": "git version built from source, 1.2" };
  for (const [version, shown] of Object.entries(passes)) {
    const r = run({ git: `echo "git version ${version}"` });
    assert.strictEqual(r.code, 0, `${version}: ${r.lines}`);
    assert.ok(r.lines[0].endsWith(`, git ${shown}`), `${version}: ${r.lines}`);
  }
});

// The oldest Node is the oldest release line Node.js still maintains; MIN_NODE in the script holds the number. The script
// runs on the Node that runs the tests, with the version it reads replaced by the one AS_NODE names.
function asNode(version) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "as-node-"));
  const file = path.join(dir, "as.cjs");
  fs.writeFileSync(file, 'Object.defineProperty(process, "version", { value: "v" + process.env.AS_NODE });\n'
    + 'Object.defineProperty(process, "versions", { value: { ...process.versions, node: process.env.AS_NODE } });\n');
  const r = run({}, { NODE_OPTIONS: `--require "${file}"`, AS_NODE: version });
  fs.rmSync(dir, { recursive: true, force: true });
  return r;
}
const MIN_NODE = Number((fs.readFileSync(SCRIPT, "utf8").match(/^const MIN_NODE = (\d+);$/m) || [])[1]);

test("a node older than the oldest maintained line is refused, with the version found and the one to install", () => {
  assert.ok(MIN_NODE >= 22, "preflight.cjs holds the oldest Node as MIN_NODE");
  for (const version of [`${MIN_NODE - 1}.99.9`, `${MIN_NODE - 2}.20.8`, "9.11.2"]) {
    const r = asNode(version);
    assert.deepStrictEqual(r.lines, [`missing: node v${version} is older than ${MIN_NODE} — install node ${MIN_NODE} or newer: https://nodejs.org`]);
    assert.strictEqual(r.code, 1);
  }
});

test("the oldest maintained node and newer ones pass", () => {
  for (const version of [`${MIN_NODE}.0.0`, `${MIN_NODE + 1}.2.3`, `${MIN_NODE + 4}.0.0`, "100.0.0"]) {
    assert.deepStrictEqual(asNode(version), { code: 0, lines: [`ok: orca 1.4.256, gh octo, node v${version}, git 2.40.0`] });
  }
});

test("two failures: both lines in one run", () => {
  const r = run({ orca: null, gh: null });
  assert.strictEqual(r.code, 1);
  assert.ok(r.lines.some((l) => /Orca/.test(l)), r.lines.join("\n"));
  assert.ok(r.lines.some((l) => /cli\.github\.com/.test(l)), r.lines.join("\n"));
});

test("hung tool: times out into a missing line", () => {
  const start = Date.now();
  const r = run({ gh: "exec /bin/sleep 30" }, { PREFLIGHT_TIMEOUT_MS: "1500" });
  assert.ok(Date.now() - start < 10000, "script hung");
  assert.strictEqual(r.code, 1);
  assert.ok(r.lines.some((l) => /^missing: .*gh/.test(l)), r.lines.join("\n"));
});

// The audit ran `--runtime=claude-app` and got Orca checked instead: an argument the script did not know was ignored.
function runArgs(args, overrides = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "preflight-"));
  for (const [name, body] of Object.entries({ ...OK, orca: null, ...overrides })) {
    if (body === null) continue;
    fs.writeFileSync(path.join(dir, name), "#!/bin/sh\n" + body + "\n");
    fs.chmodSync(path.join(dir, name), 0o755);
  }
  // A home of its own with the transcripts folder the Claude app check looks for: the machine's own home must not matter.
  const home = path.join(dir, "home");
  fs.mkdirSync(path.join(home, ".claude", "projects"), { recursive: true });
  const r = spawnSync(process.execPath, [SCRIPT, ...args], { env: { PATH: dir, HOME: home, USERPROFILE: home }, encoding: "utf8", timeout: 20000 });
  fs.rmSync(dir, { recursive: true, force: true });
  return { code: r.status, out: r.stdout };
}

test("--runtime=claude-app is the Claude app check, and an unknown argument is refused", () => {
  const eq = runArgs(["--runtime=claude-app"]);
  assert.strictEqual(eq.code, 0, eq.out);
  assert.match(eq.out, /^ok: claude-app, /);
  for (const args of [["--runtime"], ["--runtime", "nope"], ["--runtim", "claude-app"], ["claude-app"]]) {
    const r = runArgs(args);
    assert.strictEqual(r.code, 1, args.join(" "));
    assert.match(r.out, /^missing: usage: /);
  }
});

// The processes above the script: a shell, then Codex, as `ps` tells them. `ps eww` adds the environment.
const above = codex => ({ ps: [
  "for pid; do :; done",
  'case "$1 $pid" in',
  `  "ww ${process.pid}") echo "  4242 ??  /bin/zsh -c node preflight.cjs" ;;`,
  `  "eww ${process.pid}") echo "/bin/zsh -c node preflight.cjs PATH=/bin SECRET=hush" ;;`,
  `  "ww 4242") echo "  1 ${codex.tty}  ${codex.command}" ;;`,
  `  "eww 4242") echo "${codex.command} SECRET=hush ${codex.env} HOME=/h" ;;`,
  "  *) exit 1 ;;",
  "esac",
].join("\n") });
const IN_CODEX = { CODEX_THREAD_ID: "t1" }, HANDLE = "ORCA_TERMINAL_HANDLE=term_ab12-cd";

test("in Codex without the terminal's handle: gives the export, and nothing else of the process that holds it", () => {
  const r = run(above({ tty: "ttys025", command: "codex --no-daemon", env: HANDLE }), IN_CODEX);
  assert.strictEqual(r.code, 1);
  assert.deepStrictEqual(r.lines, ["missing: ORCA_TERMINAL_HANDLE, which Codex's shell_environment_policy keeps from the commands it runs — start every command of this hub with: export ORCA_TERMINAL_HANDLE=term_ab12-cd;"]);
});

test("in Codex with the handle, and outside Codex without it: nothing is missing", () => {
  assert.strictEqual(run({}, { ...IN_CODEX, ORCA_TERMINAL_HANDLE: "term_ab12-cd" }).code, 0);
  assert.strictEqual(run().code, 0);
  for (const k of ["ORCA_AGENT_SESSION_ID", "ORCA_AGENT_SESSION_TOOL_TOKEN"]) assert.strictEqual(run({}, { ...IN_CODEX, [k]: "s1" }).code, 0, "an Orca chat has no terminal handle");
});

// A session resumed in another terminal still has the first one's export in its conversation, and would take its mail.
test("in Codex with another terminal's handle: gives this terminal's", () => {
  const r = run(above({ tty: "ttys025", command: "codex resume --last", env: HANDLE }), { ...IN_CODEX, ORCA_TERMINAL_HANDLE: "term_old" });
  assert.deepStrictEqual([r.code, r.lines], [1, ["missing: the ORCA_TERMINAL_HANDLE of this terminal: term_old is another terminal's — start every command of this hub with: export ORCA_TERMINAL_HANDLE=term_ab12-cd;"]]);
  assert.strictEqual(run(above({ tty: "ttys025", command: "codex", env: HANDLE }), { ...IN_CODEX, ORCA_TERMINAL_HANDLE: "term_ab12-cd" }).code, 0);
  assert.strictEqual(run(above({ tty: "??", command: "codex app-server", env: HANDLE }), { ...IN_CODEX, ORCA_TERMINAL_HANDLE: "term_set" }).code, 0, "one that cannot be compared stays");
});

test("a folder that has a server's name is not one", () => {
  for (const command of ["codex --cd /w/remote-control", "codex -C /w/app-server resume"]) {
    const r = run(above({ tty: "ttys025", command, env: HANDLE }), IN_CODEX);
    assert.ok(r.lines.length === 1 && r.lines[0].endsWith("export ORCA_TERMINAL_HANDLE=term_ab12-cd;"), `${command}: ${r.lines}`);
  }
});

test("a handle that may be another terminal's is not given: the developer starts Codex again", () => {
  const cases = {
    "a shared Codex server": { tty: "ttys025", command: "codex app-server --listen unix://", env: HANDLE },
    "a server under a name of its own": { tty: "ttys025", command: "/opt/bin/codex-app-server --listen unix://", env: HANDLE },
    "an exec server": { tty: "ttys025", command: "codex exec-server", env: HANDLE },
    "a remote control server": { tty: "ttys025", command: "codex -c a=b remote-control", env: HANDLE },
    "a server after an option value with a space": { tty: "ttys025", command: "codex -c a='/Users/x/Application Support/orca' app-server", env: HANDLE },
    "a server of the native build": { tty: "ttys025", command: "/opt/codex-aarch64-apple-darwin app-server", env: HANDLE },
    "a server started by node": { tty: "ttys025", command: "node /opt/bin/codex --search app-server", env: HANDLE },
    "a process without a terminal": { tty: "??", command: "codex", env: HANDLE },
    "a prompt that names a handle": { tty: "ttys025", command: "codex use ORCA_TERMINAL_HANDLE=term_other now", env: "A=b" },
    "no handle at all": { tty: "ttys025", command: "codex", env: "A=b" },
  };
  for (const [name, codex] of Object.entries(cases)) {
    const r = run(above(codex), IN_CODEX);
    assert.strictEqual(r.code, 1, name);
    assert.ok(r.lines.length === 1 && r.lines[0].endsWith(`start Codex again in an Orca terminal, with: codex -c "shell_environment_policy.set.ORCA_TERMINAL_HANDLE='$ORCA_TERMINAL_HANDLE'"`), `${name}: ${r.lines}`);
  }
});

test("inside Codex's sandbox the handle is looked for again outside it", () => {
  const r = run({ ps: "exit 1" }, { ...IN_CODEX, CODEX_SANDBOX: "seatbelt" });
  assert.ok(r.lines.some(l => /^missing: ORCA_TERMINAL_HANDLE.*outside the sandbox$/.test(l)), r.lines.join("\n"));
});
