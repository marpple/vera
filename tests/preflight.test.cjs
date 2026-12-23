const { test } = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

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
  gh: [
    'case "$1 $2" in',
    '  "auth status") echo "  ✓ Logged in to github.com account octo (keyring)" ;;',
    "  *) exit 2 ;;",
    "esac",
  ].join("\n"),
};

// Builds a PATH dir of stub executables; a null body leaves that tool out.
function run(overrides = {}, env = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "preflight-"));
  const bodies = { ...OK, ...overrides };
  for (const [name, body] of Object.entries(bodies)) {
    if (body === null) continue;
    const file = path.join(dir, name);
    fs.writeFileSync(file, "#!/bin/sh\n" + body + "\n");
    fs.chmodSync(file, 0o755);
  }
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
  const r = run({ gh: 'echo "You are not logged into any GitHub hosts." >&2; exit 1' });
  assert.strictEqual(r.code, 1);
  assert.ok(r.lines.some((l) => /^missing: .*gh auth login/.test(l)), r.lines.join("\n"));
});

test("git absent: names git", () => {
  const r = run({ git: null });
  assert.strictEqual(r.code, 1);
  assert.ok(r.lines.some((l) => /^missing: git\b/.test(l)), r.lines.join("\n"));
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
function runArgs(args) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "preflight-"));
  for (const [name, body] of Object.entries({ ...OK, orca: null })) {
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
