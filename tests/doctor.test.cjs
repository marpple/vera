"use strict";
// Keeps true: doctor.cjs says whether the Vera of a machine is in good shape, and changes nothing there. Its first line
// is ok: or found: with the counts, then one problem:, warn: or note: line per finding, each on one line. An install
// behind the latest version, or from another marketplace, is a problem with the commands for that install: the copy the
// script runs from, each scope in a Claude Code folder's record, and each Codex home. Each state a hub folder can be
// left in has its line, no line tells anyone to resume a hub whose sync runs, and a hub in good shape prints nothing.
// Exit 1 only with a problem. It runs skills/hub/scripts/doctor.cjs with a HOME and client folders of the test, never
// the machine's own, and with no `claude` or `codex` on the PATH: the script starts neither.
require("./git-env.cjs");
const { test, before, after } = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const { execFile, execFileSync, spawn } = require("node:child_process");
const { atEnd } = require("./helpers.cjs");

const ROOT = path.join(__dirname, "..");
const HUB = path.join(ROOT, "skills", "hub");
const SCRIPT = path.join(HUB, "scripts", "doctor.cjs");
const OWN = fs.readFileSync(path.join(HUB, "VERSION"), "utf8").trim();
const [MAJOR, MINOR] = OWN.split(".").map(Number);
const NEXT = `${MAJOR}.${MINOR + 1}.0`, PREV = "0.0.1";
// The commands for the copy under test: Claude Code's in a checkout, Codex's in one below a `.codex` folder.
const COMMANDS = require(path.join(HUB, "scripts", "latest.cjs")).commands();
const TEMPLATES = fs.readdirSync(path.join(HUB, "templates")).filter(n => n !== "state.js");
const DAY = 24 * 60 * 60 * 1000;

const dirs = [];
// A machine of the test: a home with Claude Code's folder in it, a Codex home that is not made yet, and a hub root
// whose path holds a space.
function machine() {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "doctor-")));
  dirs.push(base);
  const m = { base, home: path.join(base, "home"), claude: path.join(base, "home", ".claude"), codex: path.join(base, "codex"), root: path.join(base, "work spaces", "_hub") };
  for (const d of [m.home, m.root]) fs.mkdirSync(d, { recursive: true });
  return m;
}
// The record Claude Code keeps of its plugins in one configuration folder: each id with one entry per scope.
function claudeHome(home, plugins) {
  fs.mkdirSync(path.join(home, "plugins"), { recursive: true });
  fs.writeFileSync(path.join(home, "plugins", "installed_plugins.json"), typeof plugins === "string" ? plugins : JSON.stringify({ version: 2, plugins }, null, 2));
}
function codexHome(home, ids, versions) {
  fs.mkdirSync(home, { recursive: true });
  fs.writeFileSync(path.join(home, "config.toml"), `model = "x"\n\n${ids.map(id => `[plugins.${id.includes("'") ? id : `"${id}"`}]\nenabled = true\n`).join("\n")}\n[marketplaces.mco]\nsource_type = "git"\n`);
  for (const v of versions || []) fs.mkdirSync(path.join(home, "plugins", "cache", "mco", "vera", v), { recursive: true });
}

// The server stands in for main's plugin.json: GET /v/<version> answers that version, /hang never answers.
let server, base;
const hung = [];
before(async () => {
  server = http.createServer((req, res) => {
    const m = req.url.match(/^\/v\/(.+)$/);
    if (m) res.end(JSON.stringify({ name: "vera", version: decodeURIComponent(m[1]) }));
    else if (req.url === "/hang") hung.push(res);
    else { res.statusCode = 500; res.end(); }
  });
  await new Promise(r => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => {
  for (const res of hung) res.destroy();
  server.close();
  for (const d of dirs) fs.rmSync(d, { recursive: true, force: true });
});

// One run on the machine m. latest: the version main holds; url: what the lookup asks in its place; neither: no lookup.
function doctor(m, args = [], { latest, url, env = {} } = {}) {
  const all = { PATH: "/usr/bin:/bin", HOME: m.home, CODEX_HOME: m.codex,
    ...(latest || url ? { VERA_LATEST_URL: url ? base + url : `${base}/v/${latest}`, VERA_UPDATE_TIMEOUT_MS: "20000" } : { VERA_UPDATE_CHECK: "0" }), ...env };
  return new Promise(resolve => execFile(process.execPath, [SCRIPT, ...args], { env: all, cwd: os.tmpdir(), encoding: "utf8", timeout: 30000, killSignal: "SIGKILL" },
    (err, stdout, stderr) => resolve({ status: err ? err.code : 0, stdout, stderr, lines: stdout.split("\n").filter(Boolean) })));
}
// A path as the script writes it into a command.
const q = s => /^[\w@%+=:,.\/-]+$/.test(s) ? s : `'${s}'`;
const NOT_LOOKED_UP = `note: ${HUB}: the latest version was not looked up, so the installs are compared with the newest on this machine, ${OWN}`;
// The copy under test is a git checkout: its owner pulls it, and no client's update reaches it.
const COPY_BEHIND = `warn: this copy (${HUB}): it is a git checkout at ${OWN}, and ${NEXT} is out: pull it when you want the newer skill (\`git -C ${q(ROOT)} pull\`)`;
const of = (r, word) => r.lines.filter(l => l.startsWith(word + ":"));
const rx = s => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const state = S => `window.HUB_STATE = ${JSON.stringify({ v: 2, closed: false, lanes: [], workers: [], decisions: [], log: [], ...S }, null, 2)};\n`;
const archive = workers => `window.HUB_ARCHIVE = ${JSON.stringify({ items: {}, decisions: [], workers })};\n`;
// A hub folder with the templates of this copy, as a hub that just resumed holds them.
function put(root, name, files, { days = 0, templates = true } = {}) {
  const dir = path.join(root, name);
  fs.mkdirSync(dir, { recursive: true });
  for (const [f, text] of Object.entries(files)) fs.writeFileSync(path.join(dir, f), text);
  if (templates && files["state.js"]) for (const t of TEMPLATES) fs.copyFileSync(path.join(HUB, "templates", t), path.join(dir, t));
  if (days) for (const f of Object.keys(files)) fs.utimesSync(path.join(dir, f), new Date(Date.now() - days * DAY), new Date(Date.now() - days * DAY));
  return dir;
}
const item = (id, status) => ({ id, title: `Title ${id}`, status });
const lane = (...items) => [{ name: "Base", items }];
// A process with the folder's sync.cjs in its command, named by its sync.pid: the sync of a hub in use. It runs a file
// of its own that only waits, and the folder's sync.cjs stays the template's copy.
function runSync(t, dir, { cwd } = {}) {
  const keep = path.join(dir, "keep.cjs");
  fs.writeFileSync(keep, "setTimeout(() => {}, 300000);\n");
  const child = spawn(process.execPath, cwd ? ["./keep.cjs", "sync.cjs"] : [keep, path.join(dir, "sync.cjs")], { stdio: "ignore", cwd: cwd || os.tmpdir() });
  atEnd(t, () => child.kill("SIGKILL"));
  fs.writeFileSync(path.join(dir, "sync.pid"), String(child.pid));
  return child.pid;
}
// Every entry under a folder, with its time and size: "nothing written" compares two of these.
function snapshot(dir) {
  const out = {};
  const walk = d => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) { out[p] = "dir"; walk(p); } else out[p] = `${fs.statSync(p).mtimeMs} ${fs.statSync(p).size}`; } };
  walk(dir);
  return out;
}

test("with no hub root and no client it checks this copy alone, and says when the latest version was not looked up", async () => {
  const m = machine(), expected = ["ok: 1 install and 0 hub folders checked, nothing to look at", NOT_LOOKED_UP];
  const off = await doctor(m);
  assert.deepStrictEqual([off.status, off.lines, off.stderr], [0, expected, ""]);
  const failed = await doctor(m, [], { url: "/500" });
  assert.deepStrictEqual([failed.status, failed.lines], [0, expected], "a lookup that failed");
  const slow = await doctor(m, [], { url: "/hang", env: { VERA_UPDATE_TIMEOUT_MS: "200" } });
  assert.deepStrictEqual([slow.status, slow.lines], [0, expected], "a lookup that never answers ends at its limit");
  assert.ok(!fs.existsSync(m.claude) && !fs.existsSync(m.codex), "it makes no folder of a client");
});

test("this copy at the latest version is ok with no note; behind it, a checkout is told to pull and any other copy to update", async () => {
  const m = machine();
  const same = await doctor(m, [], { latest: OWN });
  assert.deepStrictEqual([same.status, same.lines], [0, ["ok: 1 install and 0 hub folders checked, nothing to look at"]]);
  const r = await doctor(m, [], { latest: NEXT });
  assert.deepStrictEqual([r.status, r.lines], [0, ["found: 0 problems and 1 warning in 1 install and 0 hub folders", COPY_BEHIND]]);
  // A copy that is no checkout and in no client's cache, as `npx skills` leaves one.
  const skill = path.join(m.home, ".agents", "skills", "hub");
  fs.mkdirSync(path.join(skill, "templates"), { recursive: true });
  fs.cpSync(path.join(HUB, "scripts"), path.join(skill, "scripts"), { recursive: true });
  fs.copyFileSync(path.join(HUB, "VERSION"), path.join(skill, "VERSION"));
  claudeHome(m.claude, { "vera@mco": [{ scope: "user", version: NEXT }] });
  const [status, lines] = await new Promise(resolve => execFile(process.execPath, [path.join(skill, "scripts", "doctor.cjs")],
    { env: { PATH: "/usr/bin:/bin", HOME: m.home, CODEX_HOME: m.codex, VERA_LATEST_URL: `${base}/v/${NEXT}`, VERA_UPDATE_TIMEOUT_MS: "20000" }, encoding: "utf8" }, (err, stdout) => resolve([err ? err.code : 0, stdout.split("\n").filter(Boolean)])));
  assert.strictEqual(status, 1, "a client that is current does not make this copy current");
  assert.strictEqual(lines[0], "found: 1 problem and 0 warnings in 2 installs and 0 hub folders");
  assert.match(lines[1], new RegExp(`^problem: this copy \\(${rx(skill)}\\): it is ${rx(OWN)}, and ${rx(NEXT)} is out: \`.+\`$`));
});

test("a copy ahead of main, as a checkout before its release is, holds no install to a version that is not out", async () => {
  const m = machine();
  claudeHome(m.claude, { "vera@mco": [{ scope: "user", version: PREV, installPath: path.join(m.base, "cache", PREV) }] });
  codexHome(m.codex, ["vera@mco"], [PREV]);
  const r = await doctor(m, [], { latest: PREV });
  assert.deepStrictEqual([r.status, r.lines], [0, ["ok: 3 installs and 0 hub folders checked, nothing to look at"]]);
});

test("each scope Claude Code records is an install: one behind and one from another marketplace are problems", async () => {
  const m = machine(), other = path.join(m.base, "pro file"), app = path.join(m.base, "app"), gone = path.join(m.base, "gone project");
  fs.mkdirSync(app);
  claudeHome(m.claude, {
    "vera@mco": [{ scope: "user", version: NEXT, installPath: path.join(m.base, "cache", NEXT) }, { scope: "project", projectPath: app, version: OWN, installPath: path.join(m.base, "cache", OWN) },
      { scope: "local", projectPath: app, version: "unknown" }, { scope: "project", projectPath: gone, version: PREV }],
    "vera@vera": [{ scope: "user", version: "0.6.1" }], "vera-other@mco": [{ scope: "user", version: "0.0.1" }], "hud@x": [{ scope: "user", version: "0.0.1" }], "vera@old": { version: "0.1.0" },
  });
  claudeHome(other, { "vera@mco": [{ scope: "local", projectPath: app, version: PREV }] });
  const r = await doctor(m, ["--claude-home", other, "--claude-home", other + path.sep, "--claude-home", m.claude], { latest: NEXT });
  assert.strictEqual(r.status, 1);
  assert.strictEqual(r.lines[0], "found: 3 problems and 1 warning in 6 installs and 0 hub folders", "four in the first folder, one in the second, each folder read once, and this copy; the record of a project that is gone is none");
  assert.deepStrictEqual(of(r, "problem"), [
    `problem: Claude Code (${m.claude}), project scope of ${app}: vera@mco is ${OWN}, and ${NEXT} is out: \`claude plugin marketplace update mco && claude plugin update vera@mco --scope project\`, run in ${app}`,
    `problem: Claude Code (${m.claude}), user scope: vera@vera comes from another marketplace than mco, which no release reaches: uninstall it there (\`claude plugin uninstall vera@vera --scope user\`) and install vera@mco (README.md, "Install")`,
    `problem: Claude Code (${other}), local scope of ${app}: vera@mco is ${PREV}, and ${NEXT} is out: \`CLAUDE_CONFIG_DIR=${q(other)} claude plugin marketplace update mco && CLAUDE_CONFIG_DIR=${q(other)} claude plugin update vera@mco --scope local\`, run in ${app}`,
  ]);
  assert.deepStrictEqual(of(r, "warn"), [COPY_BEHIND], "this copy is no copy of a client's cache, so the client's update did not reach it");
  assert.deepStrictEqual(of(r, "note"), [
    `note: Claude Code (${m.claude}), project scope of ${gone}: the folder of that project is gone, so this record of vera@mco is stale and was not compared`,
    `note: Claude Code (${m.claude}): its record of vera@old is not a list of installs, so it was not checked`,
    `note: Claude Code (${m.claude}), local scope of ${app}: the version of vera@mco there (unknown) is not a version, so it was not compared`]);
});

test("a copy in a client's plugin cache behind that client's current install is a session from before the update", async () => {
  // The script runs from a copy of the skill in the cache of the test's Claude Code folder, as an old session's does.
  const m = machine(), old = path.join(m.claude, "plugins", "cache", "mco", "vera", OWN), skill = path.join(old, "skills", "hub");
  fs.mkdirSync(path.join(skill, "templates"), { recursive: true });
  fs.cpSync(path.join(HUB, "scripts"), path.join(skill, "scripts"), { recursive: true });
  fs.copyFileSync(path.join(HUB, "VERSION"), path.join(skill, "VERSION"));
  claudeHome(m.claude, { "vera@mco": [{ scope: "user", version: NEXT, installPath: path.join(m.claude, "plugins", "cache", "mco", "vera", NEXT) }] });
  const run = () => new Promise(resolve => execFile(process.execPath, [path.join(skill, "scripts", "doctor.cjs")],
    { env: { PATH: "/usr/bin:/bin", HOME: m.home, CODEX_HOME: m.codex, VERA_LATEST_URL: `${base}/v/${NEXT}`, VERA_UPDATE_TIMEOUT_MS: "20000" }, encoding: "utf8" }, (err, stdout) => resolve([err ? err.code : 0, stdout.split("\n").filter(Boolean)])));
  assert.deepStrictEqual(await run(), [0, ["found: 0 problems and 1 warning in 2 installs and 0 hub folders",
    `warn: this copy (${skill}): it is ${OWN}, and vera@mco ${NEXT} is installed on this machine: a session that runs this copy holds the old skill until it starts again (in Claude Code, \`/reload-plugins\`)`]]);
  // A record of a project that is gone names this copy: it is no install, and the copy still shows.
  claudeHome(m.claude, { "vera@mco": [{ scope: "user", version: NEXT }, { scope: "project", projectPath: path.join(m.base, "gone"), version: OWN, installPath: old }] });
  assert.strictEqual((await run())[1].filter(l => l.startsWith("warn: this copy")).length, 1);
  claudeHome(m.claude, { "vera@mco": [{ scope: "user", version: OWN, installPath: old }] });
  const [status, lines] = await run();
  assert.deepStrictEqual([status, lines[0]], [1, "found: 1 problem and 0 warnings in 1 install and 0 hub folders"], "the record names this copy: one install, behind");
});

test("with no answer, an install behind another of this machine still shows", async () => {
  const m = machine();
  claudeHome(m.claude, { "vera@mco": [{ scope: "user", version: NEXT }] });
  codexHome(m.codex, ["vera@mco"], [OWN]);
  const r = await doctor(m);
  assert.strictEqual(r.status, 1);
  assert.strictEqual(r.lines[0], "found: 1 problem and 1 warning in 3 installs and 0 hub folders");
  assert.deepStrictEqual(of(r, "problem").map(l => l.split(": `")[0]), [`problem: Codex (${m.codex}): vera@mco is ${OWN}, and ${NEXT} is out`]);
  assert.deepStrictEqual(of(r, "warn"), [COPY_BEHIND]);
  assert.deepStrictEqual(of(r, "note"), [`note: ${HUB}: the latest version was not looked up, so the installs are compared with the newest on this machine, ${NEXT}`]);
});

test("a command acts on the folder of its line, whatever folder this session runs with", async () => {
  const m = machine(), profile = path.join(m.base, "profile"), usual = path.join(m.home, ".codex");
  claudeHome(m.claude, { "vera@vera": [{ scope: "user", version: "0.6.1" }] });
  claudeHome(profile, { "vera@mco": [{ scope: "user", version: OWN, installPath: ROOT }] });
  codexHome(usual, ["vera@mco"], [PREV]);
  codexHome(m.codex, ["vera@mco"], [OWN, PREV]);
  const r = await doctor(m, ["--claude-home", m.claude, "--codex-home", usual], { latest: OWN, env: { CLAUDE_CONFIG_DIR: profile } });
  assert.deepStrictEqual(of(r, "problem"), [
    `problem: Claude Code (${m.claude}), user scope: vera@vera comes from another marketplace than mco, which no release reaches: uninstall it there (\`env -u CLAUDE_CONFIG_DIR claude plugin uninstall vera@vera --scope user\`) and install vera@mco (README.md, "Install")`,
    `problem: Codex (${usual}): vera@mco is ${PREV}, and ${OWN} is out: \`env -u CODEX_HOME codex plugin marketplace upgrade mco && env -u CODEX_HOME codex plugin add vera@mco\``,
  ], "the client's default folder, named while the session runs with another: the variable is taken away");
});

test("a folder the environment names is read in place of the home's, and its commands name it", async () => {
  const m = machine(), env = path.join(m.base, "profile");
  claudeHome(m.claude, { "vera@vera": [{ scope: "user", version: "0.6.1" }] });
  claudeHome(env, { "vera@mco": [{ scope: "user", version: OWN, installPath: ROOT }] });
  const r = await doctor(m, [], { latest: NEXT, env: { CLAUDE_CONFIG_DIR: env } });
  assert.deepStrictEqual(r.lines, ["found: 1 problem and 0 warnings in 1 install and 0 hub folders",
    `problem: Claude Code (${env}), user scope: vera@mco is ${OWN}, and ${NEXT} is out: \`CLAUDE_CONFIG_DIR=${q(env)} claude plugin marketplace update mco && CLAUDE_CONFIG_DIR=${q(env)} claude plugin update vera@mco --scope user\``],
  "the install named as this copy's folder is counted once");
});

test("a record that cannot be read is a note, and a folder with none is said only when it was named", async () => {
  const m = machine(), named = path.join(m.base, "profile"), broken = path.join(m.base, "broken");
  claudeHome(m.claude, "<html>not json</html>");
  claudeHome(broken, "[]");
  fs.mkdirSync(path.join(m.codex, "config.toml"), { recursive: true });
  const r = await doctor(m, ["--claude-home", named, "--claude-home", broken, "--codex-home", named]);
  assert.strictEqual(r.status, 0);
  assert.strictEqual(r.lines[0], "ok: 1 install and 0 hub folders checked, nothing to look at");
  assert.deepStrictEqual(of(r, "note"), [
    `note: Claude Code (${m.claude}): its plugins/installed_plugins.json holds no list of plugins, so its installs were not checked`,
    `note: Claude Code (${named}): its plugins/installed_plugins.json cannot be read (ENOENT), so this folder was not read`,
    `note: Claude Code (${broken}): its plugins/installed_plugins.json holds no list of plugins, so its installs were not checked`,
    `note: Codex (${m.codex}): its config.toml is not a file, so this folder was not read`,
    `note: Codex (${named}): its config.toml cannot be read (ENOENT), so this folder was not read`, NOT_LOOKED_UP]);
  assert.ok(!fs.existsSync(named), "it does not make a folder that was named");
});

test("each Codex home is read from its config.toml and its plugin cache", async () => {
  const m = machine(), second = path.join(m.base, "codex two"), third = path.join(m.base, "codex-3"), fourth = path.join(m.base, "codex-4"), fifth = path.join(m.base, "codex-5");
  codexHome(m.codex, ["hud@x", "vera@mco"], [PREV, OWN]);
  codexHome(second, ["vera@vera"]);
  codexHome(third, ["vera@mco"]);
  codexHome(fourth, ["vera@mco"], [NEXT]);
  codexHome(fifth, ["'vera@old;touch x'"]);
  const args = [second, third, fourth, fifth, m.codex].flatMap(h => ["--codex-home", h]);
  const r = await doctor(m, args, { latest: NEXT });
  assert.strictEqual(r.status, 1);
  assert.strictEqual(r.lines[0], "found: 3 problems and 1 warning in 6 installs and 0 hub folders", "the home named again is read once");
  assert.deepStrictEqual(of(r, "problem"), [
    `problem: Codex (${m.codex}): vera@mco is ${OWN}, and ${NEXT} is out: \`CODEX_HOME=${q(m.codex)} codex plugin marketplace upgrade mco && CODEX_HOME=${q(m.codex)} codex plugin add vera@mco\``,
    `problem: Codex (${second}): vera@vera comes from another marketplace than mco, which no release reaches: remove it there (\`CODEX_HOME=${q(second)} codex plugin remove vera@vera\`) and install vera@mco (README.md, "Install")`,
    `problem: Codex (${fifth}): vera@old;touch x comes from another marketplace than mco, which no release reaches: remove it there (\`CODEX_HOME=${q(fifth)} codex plugin remove 'vera@old;touch x'\`) and install vera@mco (README.md, "Install")`,
  ]);
  assert.deepStrictEqual(of(r, "note"), [`note: Codex (${third}): its plugin cache holds no version of vera@mco, so its version was not compared`]);
  const inHome = { ...m, codex: path.join(m.home, ".codex") };
  assert.deepStrictEqual((await doctor(inHome, [], { latest: NEXT })).lines.slice(1), [COPY_BEHIND], "no Codex on this machine");
  codexHome(inHome.codex, ["vera@mco"], [OWN]);
  assert.strictEqual(of(await doctor(inHome, [], { latest: NEXT }), "problem")[0],
    `problem: Codex (${inHome.codex}): vera@mco is ${OWN}, and ${NEXT} is out: \`codex plugin marketplace upgrade mco && codex plugin add vera@mco\``, "the home's own folder needs no name in its commands");
});

test("a hub folder in good shape prints nothing: open and just written, closed, and prepared today", async () => {
  const m = machine();
  put(m.root, "open", { "state.js": state({ lanes: lane(item("N1", "merged"), item("N2", "active")), workers: [{ item: "N2", tone: "active", path: m.home }, { item: "N1", tone: "done", path: path.join(m.base, "gone") }] }), "spec.md": "- G1.\n", "archive.js": archive([]) });
  put(m.root, "closed", { "state.js": state({ closed: true, lanes: lane(item("N1", "merged")), workers: [{ item: "N1", tone: "done", path: path.join(m.base, "gone") }] }), "archive.js": archive([{ item: "N0", tone: "done", path: path.join(m.base, "gone-too") }]) }, { days: 90, templates: false });
  put(m.root, "closed copy", { "state.good.js": state({ closed: true }) }, { days: 90 });
  put(m.root, "prepared", { "spec.md": "- G1.\n", "ready.md": "x\n" });
  fs.writeFileSync(path.join(m.root, "big work.project.md"), "Status: open\n");
  fs.writeFileSync(path.join(m.root, ".DS_Store"), "x");
  fs.symlinkSync(path.join(m.root, "open"), path.join(m.root, "z-link to open")); // the hub once, not twice
  const r = await doctor(m, [m.root, m.root + path.sep]);
  assert.strictEqual(r.status, 0, r.stderr);
  assert.deepStrictEqual(r.lines, ["ok: 1 install and 4 hub folders (1 open, 2 closed) checked, nothing to look at", NOT_LOOKED_UP]);
});

test("each state a hub folder was left in has its line", async t => {
  const m = machine(), p = n => path.join(m.root, n), kept = path.join(m.base, "kept worktree"), parent = path.join(m.base, "parent");
  fs.mkdirSync(kept);
  fs.mkdirSync(parent);
  put(m.root, "a-left", { "state.js": state({ lanes: lane(item("N1", "merged"), item("N2", "todo")) }) }, { days: 9 });
  put(m.root, "c-merged", { "state.js": state({ lanes: lane(item("N1", "merged"), item("N2", "merged")) }) }, { days: 30 });
  put(m.root, "d-lost", { "state.js": state({ lanes: lane(item("N1", "active")), workers: [{ item: "N1", tone: "active", path: path.join(m.base, "gone 1") }, { item: "N2", tone: "support", path: path.join(m.base, "gone-2") }, { item: "N3", tone: "done", path: path.join(m.base, "gone-3") }, { item: "N4", tone: "active", path: kept }, { tone: "active", path: 7 }] }) });
  put(m.root, "e-closed", { "state.js": state({ closed: true, hubWorktree: parent, workers: [{ item: "N1", tone: "done", path: kept }, { item: "N2", tone: "done", path: parent }] }), "archive.js": archive([{ item: "N0", tone: "done", path: kept }]) }, { days: 30 });
  const closing = put(m.root, "f-closed-sync", { "state.js": state({ closed: true }) }, { days: 30 });
  put(m.root, "g-saved", { "state.good.js": state({}), "spec.md": "- G1.\n" });
  put(m.root, "h-prepared", { "spec.md": "- G1.\n" }, { days: 8 });
  put(m.root, "i-old", { "state.js": `window.HUB_STATE = ${JSON.stringify({ closed: false, lanes: lane(item("N1", "todo")), workers: "none" })};\n` }, { templates: false });
  put(m.root, "j-stray", { "notes.txt": "x\n" });
  fs.writeFileSync(p("stray.html"), "x");
  fs.symlinkSync(path.join(m.base, "nowhere"), p("z-link"));
  const pid = runSync(t, closing);
  // A sync.pid of a process that is gone, and one of another hub's sync: neither is this hub's sync.
  const dead = spawn(process.execPath, ["-e", ""], { stdio: "ignore" });
  await new Promise(r => dead.on("exit", r));
  fs.writeFileSync(path.join(p("c-merged"), "sync.pid"), String(dead.pid));
  fs.writeFileSync(path.join(p("a-left"), "sync.pid"), String(pid));

  const r = await doctor(m, [m.root]);
  assert.strictEqual(r.status, 0, "a warning is no problem");
  assert.strictEqual(r.lines[0], "found: 0 problems and 10 warnings in 1 install and 8 hub folders (4 open, 2 closed)");
  assert.deepStrictEqual(of(r, "problem"), []);
  assert.deepStrictEqual(of(r, "warn"), [
    `warn: ${p("a-left")}: the hub is open, state.js was last written 9 days ago, and no sync runs: resume it to go on, or to park what is left and close it`,
    `warn: ${p("c-merged")}: every one of its 2 items is merged and the hub is not closed: resume it to finish the close (cleanup.md, "Closing the hub")`,
    `warn: ${p("d-lost")}: state.js counts 2 workers whose worktree is gone (N1: ${path.join(m.base, "gone 1")}, N2: ${path.join(m.base, "gone-2")}): the next resume reconciles the worker list`,
    `warn: ${p("e-closed")}: the hub is closed, and 1 worktree of its workers is still there (${kept}): clean up as step 1 of cleanup.md, "Closing the hub", does, unless a later hub took the folder`,
    `warn: ${closing}: the hub is closed, and its sync still runs (pid ${pid}): \`node '${path.join(closing, "sync.cjs")}' --stop\``,
    `warn: ${p("g-saved")}: its state.js is gone and a saved copy is left: resume the hub, which puts the copy back (dashboard.md, "state.good.js")`,
    `warn: ${p("h-prepared")}: it was prepared 8 days ago and has not started: start it (handover.md, "A handover that was cut short"), or ask the developer whether it is still wanted`,
    `warn: ${p("j-stray")}: it holds no state.js, state.good.js, or spec.md, so it is no hub folder: a hub of an older layout kept its specs, reviews and patches beside the hub folders, so read it before you remove it`,
    `warn: ${p("stray.html")}: a hub root holds hub folders and project files, and this is neither: a hub of an older layout kept its specs, reviews and patches beside the hub folders, so read it before you remove it`,
    `warn: ${p("z-link")}: a hub root holds hub folders and project files, and this is neither: a hub of an older layout kept its specs, reviews and patches beside the hub folders, so read it before you remove it`,
  ]);
  assert.deepStrictEqual(of(r, "note"), [NOT_LOOKED_UP,
    `note: ${p("i-old")}: it was built by an older version of this skill: the next resume upgrades it (upgrade.md)`,
    `note: ${p("i-old")}: ${TEMPLATES.length} of the ${TEMPLATES.length} files copied from this skill's templates are missing or not this copy's: the next resume copies them again`,
  ]);

  const longer = await doctor(m, ["--days=10", m.root]);
  assert.deepStrictEqual(of(longer, "warn").filter(l => /a-left|h-prepared/.test(l)), [], "--days moves both limits");
  assert.strictEqual(of(longer, "warn").length, 8);
});

// The stages of a project shown in Plannotator before it has a hub (staging.md, "The stages in Plannotator"): the folder then
// holds approvals/ alone, and stays as the record when the project runs in stages.
test("the sync of a hub with a long path is found where ps cuts a line that is not asked for whole", async t => {
  const m = machine(), root = path.join(m.base, "a".repeat(120), "_hub"), dir = put(root, "closed", { "state.js": state({ closed: true }) }), pid = runSync(t, dir);
  fs.writeFileSync(path.join(m.base, "ps"), '#!/bin/sh\ncase " $* " in *" -ww "*) exec /bin/ps "$@";; esac\n/bin/ps "$@" | cut -c1-80\n', { mode: 0o755 });
  const r = await doctor(m, [root], { env: { PATH: m.base + ":/usr/bin:/bin" } });
  assert.deepStrictEqual(of(r, "warn"), [`warn: ${dir}: the hub is closed, and its sync still runs (pid ${pid}): \`node ${q(path.join(dir, "sync.cjs"))} --stop\``]);
});

test("the folder that keeps a project's stages as Plannotator showed them is a note that says what it is, and no warning", async () => {
  const m = machine();
  const folder = (name, ...files) => { const dir = path.join(m.root, name); for (const f of files) { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), "x\n"); } return dir; };
  const shown = folder("shop", "approvals/STAGES.md", "approvals/STAGES/r1.json", ".DS_Store");
  const is = `note: ${shown}: it holds approvals/ alone, with the stages of a project as Plannotator showed them: the record of what the developer was shown, and of any answer they gave (staging.md, "The stages in Plannotator"). It stays as it is`;
  let r = await doctor(m, [m.root]);
  assert.strictEqual(r.status, 0, r.stderr);
  assert.deepStrictEqual(r.lines, ["ok: 1 install and 0 hub folders checked, nothing to look at", NOT_LOOKED_UP, is]);
  // Anything beside it, and approvals/ without the stages, is a folder to read, as before.
  const more = folder("shop-more", "approvals/STAGES.md", "notes.txt"), other = folder("shop-other", "approvals/PLAN.md");
  r = await doctor(m, [m.root]);
  assert.strictEqual(r.lines[0], "found: 0 problems and 2 warnings in 1 install and 0 hub folders");
  assert.deepStrictEqual(of(r, "warn").map(l => l.slice(0, l.indexOf(", so it is"))), [more, other].map(dir => `warn: ${dir}: it holds no state.js, state.good.js, or spec.md`));
  assert.deepStrictEqual(of(r, "note"), [NOT_LOOKED_UP, is]);
});

// On the Claude app a closed hub's sync serves its pages for CLOSED_CYCLES more cycles after the one that saw the close, and
// then ends. The numbers are read from the template, so that the doctor's limit cannot drift from the period they give.
test("a Claude app hub's sync within its closing period is a note, and one that runs longer is a warning", async t => {
  const sync = fs.readFileSync(path.join(HUB, "templates", "sync.cjs"), "utf8");
  const number = re => { const found = sync.match(re); assert.ok(found, `sync.cjs holds ${re}`); return Number(found[1]); };
  const period = (number(/\bCLOSED_CYCLES = (\d+)/) + 1) * number(/\bCYCLE_MS = Number\(process\.env\.VERA_CYCLE_MS\) \|\| (\d+)/);
  const m = machine(), dir = put(m.root, "closing", { "state.js": state({ closed: true, runtime: "claude-app" }) }), pid = runSync(t, dir);
  const closedFor = ms => { const at = new Date(Date.now() - ms); fs.utimesSync(path.join(dir, "state.js"), at, at); return doctor(m, [m.root]); };
  for (const ms of [0, period]) {
    const r = await closedFor(ms);
    assert.deepStrictEqual(r.lines, ["ok: 1 install and 1 hub folder (0 open, 1 closed) checked, nothing to look at", NOT_LOOKED_UP,
      `note: ${dir}: the hub closed a moment ago, and its sync (pid ${pid}) serves the open pages until they have read the close: it ends by itself`], `${ms} ms after the close`);
  }
  const late = await closedFor(period + 60000);
  assert.deepStrictEqual(of(late, "warn"), [`warn: ${dir}: the hub is closed, and its sync still runs (pid ${pid}): \`node ${q(path.join(dir, "sync.cjs"))} --stop\``]);
  assert.deepStrictEqual(of(late, "note"), [NOT_LOOKED_UP]);
});

test("no line tells anyone to resume a hub whose sync runs", async t => {
  const m = machine();
  const hub = name => put(m.root, name, { "state.js": state({ lanes: lane(item("N1", "merged")), workers: [{ item: "N1", tone: "support", path: path.join(m.base, "gone") }] }) }, { days: 30 });
  runSync(t, hub("closing"));
  // The sync was started from the folder itself, as `node sync.cjs`.
  const near = hub("near");
  runSync(t, near, { cwd: near });
  // Its state.js is away for the moment of a write, and only the saved copy is there.
  runSync(t, put(m.root, "saved", { "state.good.js": state({}) }));
  const r = await doctor(m, [m.root]);
  assert.deepStrictEqual(r.lines, ["ok: 1 install and 3 hub folders (2 open, 0 closed) checked, nothing to look at", NOT_LOOKED_UP],
    "every item merged, a worker's worktree gone, and nothing written for a month: the hub's own session sees to each");
});

test("a state file or an archive that cannot be read as data is a problem, on one line each", async () => {
  const m = machine(), p = n => path.join(m.root, n);
  put(m.root, "a-throws", { "state.js": 'throw new Error("x\\nproblem: /fake: forged");\n' });
  put(m.root, "b-empty", { "state.js": "/* nothing */\n" });
  put(m.root, "c-folder", { "spec.md": "- G1.\n" });
  fs.mkdirSync(path.join(p("c-folder"), "state.js"));
  put(m.root, "d-copy", { "state.good.js": "window.HUB_STATE = 1;\n" });
  put(m.root, "e-archive", { "state.js": state({ closed: true }), "archive.js": "window.HUB_ARCHIVE = [;\n" });
  put(m.root, "f-open-archive", { "state.js": state({}), "archive.js": "window.HUB_ARCHIVE = [];\n" });
  const r = await doctor(m, [m.root]);
  assert.strictEqual(r.status, 1);
  assert.strictEqual(r.lines[0], "found: 6 problems and 0 warnings in 1 install and 6 hub folders (1 open, 1 closed)");
  const problems = of(r, "problem");
  assert.deepStrictEqual(problems.filter((_, i) => i !== 4), [
    `problem: ${p("a-throws")}/state.js: it does not run as the page runs it (x\\u000aproblem: /fake: forged): its hub is neither open nor closed until someone reads the file`,
    `problem: ${p("b-empty")}/state.js: it sets no \`window.HUB_STATE\` object: its hub is neither open nor closed until someone reads the file`,
    `problem: ${p("c-folder")}/state.js: it is not a file: its hub is neither open nor closed until someone reads the file`,
    `problem: ${p("d-copy")}/state.good.js: it sets no \`window.HUB_STATE\` object: its hub is neither open nor closed until someone reads the file`,
    `problem: ${p("f-open-archive")}/archive.js: it sets no \`window.HUB_ARCHIVE\` object: the pages and the close read the merged items from it`,
  ]);
  assert.match(problems[4], new RegExp(`^problem: ${rx(p("e-archive"))}/archive\\.js: it does not run as the page runs it \\(.+\\): the pages and the close read the merged items from it$`));
  assert.strictEqual(r.lines.length, 1 + 6 + 1, "a message with a line break stays one line");
});

test("what cannot be reached is not taken for gone, and a pipe in place of a file holds no run", { skip: process.getuid && process.getuid() === 0 }, async t => {
  const m = machine(), locked = path.join(m.base, "locked");
  fs.mkdirSync(locked);
  put(m.root, "hub", { "state.js": state({ lanes: lane(item("N1", "active")), workers: [{ item: "N1", tone: "active", path: path.join(locked, "worktree") }] }) });
  const piped = put(m.root, "piped", { "state.js": state({ lanes: lane(item("N1", "active")) }) });
  execFileSync("mkfifo", [path.join(piped, "sync.pid")]);
  const shut = path.join(m.base, "shut", "_hub");
  put(shut, "inside", { "state.js": state({}) });
  for (const d of [locked, shut]) { fs.chmodSync(d, 0o444); atEnd(t, () => fs.chmodSync(d, 0o755)); }
  const r = await doctor(m, [m.root, shut]);
  assert.strictEqual(r.status, 1);
  assert.deepStrictEqual(r.lines, ["found: 1 problem and 0 warnings in 1 install and 2 hub folders (2 open, 0 closed)",
    `problem: ${path.join(shut, "inside")}: it cannot be reached (EACCES), so it was not checked: it may hold a hub`, NOT_LOOKED_UP]);
});

test("a folder over --mb is named with its largest part", async () => {
  const m = machine(), dir = put(m.root, "big", { "state.js": state({ closed: true }) }, { templates: false });
  fs.mkdirSync(path.join(dir, "handoff"));
  fs.writeFileSync(path.join(dir, "handoff", "a.patch"), Buffer.alloc(2 * 1024 * 1024));
  fs.writeFileSync(path.join(dir, "log.md"), Buffer.alloc(1024 * 1024));
  fs.symlinkSync(path.join(dir, "handoff"), path.join(dir, "link"));
  const r = await doctor(m, ["--mb", "3", m.root]);
  const script = path.join(HUB, "scripts", "prune.cjs"), command = `node ${/[^\w@%+=:,.\/-]/.test(script) ? `'${script}'` : script} '${dir}'`;
  assert.deepStrictEqual(of(r, "note"), [NOT_LOOKED_UP, `note: ${dir}: it holds 3 MB, 2 MB of it in handoff, and its hub is closed: \`${command}\` lists what of it is not the record`]);
  assert.strictEqual(r.lines[0], "ok: 1 install and 1 hub folder (0 open, 1 closed) checked, nothing to look at");
  assert.deepStrictEqual(of(await doctor(m, ["--mb", "4", m.root]), "note"), [NOT_LOOKED_UP], "a link is not followed, so the folder is under 4 MB");
});

test("the command for a closed hub's large folder runs as it is printed, and no other large folder gets one", async () => {
  const m = machine();
  const large = (name, files) => {
    const dir = put(m.root, name, files, { templates: false });
    fs.mkdirSync(path.join(dir, "handoff", "shots"), { recursive: true });
    fs.writeFileSync(path.join(dir, "handoff", "shots", "a.png"), Buffer.alloc(2 * 1024 * 1024));
    return dir;
  };
  const closed = large("closed one", { "state.js": state({ closed: true }) });
  const others = [large("open", { "state.js": state({}) }), large("saved", { "state.good.js": state({ closed: true }) }), large("broken", { "state.js": "window.HUB_STATE = {" }), large("prepared", { "spec.md": "# x\n" })];
  const notes = of(await doctor(m, ["--mb", "2", m.root]), "note").filter(l => l.includes("it holds"));
  assert.deepStrictEqual(notes.filter(l => l.includes("prune.cjs")).map(l => l.startsWith(`note: ${closed}: `)), [true]);
  for (const dir of others) assert.ok(notes.some(l => l.startsWith(`note: ${dir}: `) && l.endsWith("of it in handoff")), dir);
  const command = notes.find(l => l.includes("prune.cjs")).match(/`(node [^`]+)`/)[1].replace(/^node /, "\"$NODE\" ");
  const listed = execFileSync("/bin/sh", ["-c", command], { encoding: "utf8", env: { NODE: process.execPath, PATH: "/usr/bin:/bin" } });
  assert.match(listed, /^candidate: handoff\/shots: 2 MB in 1 file\n/);
  assert.ok(fs.existsSync(path.join(closed, "handoff", "shots", "a.png")), "it lists and deletes nothing");
});

test("a hub root that is not there is a note, and one that is a hub folder or cannot be listed is a problem", async () => {
  const m = machine(), hub = put(m.root, "one", { "state.js": state({}) }), none = path.join(m.base, "never made", "_hub"), file = path.join(m.base, "a file");
  fs.writeFileSync(file, "x");
  const r = await doctor(m, [none, hub, file]);
  assert.strictEqual(r.status, 1);
  assert.deepStrictEqual(r.lines, ["found: 2 problems and 0 warnings in 1 install and 0 hub folders",
    `problem: ${hub}: it is a hub folder itself: give the hub root that holds it`,
    `problem: ${file}: it cannot be listed (ENOTDIR), so its hubs were not checked`,
    NOT_LOOKED_UP, `note: ${none}: there is no such folder, so it holds no hub`]);
  assert.ok(!fs.existsSync(none), "it does not create the root");
});

test("a wrong invocation prints the usage on stderr, nothing on stdout, and exits 2", async () => {
  const m = machine();
  for (const args of [["--fix"], ["--days"], ["--days", "0"], ["--days", "week"], ["--mb", "-1"], ["--claude-home"], ["--codex-home", "--days"], [""]]) {
    const r = await doctor(m, args);
    assert.strictEqual(r.status, 2, args.join(" "));
    assert.strictEqual(r.stdout, "");
    assert.match(r.stderr, /^usage: node doctor\.cjs \[--days <n>\] \[--mb <n>\] \[--claude-home <dir>\]\.\.\. \[--codex-home <dir>\]\.\.\. \[<hub root>\.\.\.\]\n$/);
  }
});

test("a run writes nothing: the hub roots and the client folders are as they were", async () => {
  const m = machine(), other = path.join(m.base, "codex two"), empty = path.join(m.base, "empty profile");
  fs.mkdirSync(empty);
  codexHome(m.codex, ["vera@mco"], [PREV]);
  codexHome(other, ["vera@vera"]);
  claudeHome(m.claude, { "vera@mco": [{ scope: "user", version: PREV }] });
  put(m.root, "left", { "state.js": state({ lanes: lane(item("N1", "merged")), workers: [{ item: "N1", tone: "active", path: path.join(m.base, "gone") }] }), "spec.md": "- G1.\n" }, { days: 20 });
  put(m.root, "closed", { "state.js": state({ closed: true }), "archive.js": archive([]) }, { days: 20 });
  put(m.root, "saved", { "state.good.js": state({}) });
  put(m.root, "broken", { "state.js": "window.HUB_STATE = [;\n" });
  const before = snapshot(m.base);
  const r = await doctor(m, ["--codex-home", other, "--claude-home", empty, "--claude-home", path.join(m.base, "mistyped"), m.root], { latest: NEXT });
  assert.strictEqual(r.status, 1);
  assert.ok(of(r, "problem").length >= 4 && of(r, "warn").length >= 3, r.stdout);
  assert.deepStrictEqual(snapshot(m.base), before, "an empty folder and one that is not there are as they were, too");
  const src = fs.readFileSync(SCRIPT, "utf8");
  assert.ok(!/writeFileSync|renameSync|rmSync|unlinkSync|mkdirSync|appendFileSync|copyFileSync|utimesSync|chmodSync/.test(src), "the script holds no call that writes");
  assert.deepStrictEqual([...src.matchAll(/spawnSync\("([^"]+)"/g)].map(found => found[1]), ["ps"], "the only program it starts is ps: a client's own list command may write into its folder");
});

test("the guides name the script, its first words, and what requires latest.cjs and statefile.cjs", () => {
  const guide = fs.readFileSync(path.join(ROOT, "skills", "AGENTS.md"), "utf8");
  const row = name => guide.split("\n").find(l => l.startsWith(`| \`${name}\` |`)) || "";
  assert.match(row("doctor.cjs"), /installs, repairs, moves and deletes nothing/);
  assert.match(row("doctor.cjs"), /starts neither client/);
  assert.match(row("statefile.cjs"), /`doctor\.cjs`/);
  assert.match(row("latest.cjs"), /`doctor\.cjs` requires it/);
  assert.match(guide.split("\n").find(l => l.includes("A script prints a fixed first word")), /`doctor\.cjs`'s `found:`, `note:`/);
});
