"use strict";
// update-first: a hub that starts while a newer version is out is told to install it, without a question, and a fresh session starts on it.
// `updatefirst.cjs` runs from a plugin cache of the test's own, and the line it prints runs in a real shell with a stand-in `claude` or `codex`
// that changes that cache alone: no plugin of this computer is looked at, installed or updated. The steps are read in the packaged references.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const { execFile, execFileSync, spawnSync } = require("node:child_process");
const { unchannel } = require("./helpers.cjs");
const { copies, stableHas, whileExperiment } = require("./channel.cjs");

const FEATURE = "update-first", ROOT = path.join(__dirname, ".."), OLD = "0.1.0", NEW = "0.1.1";
const doc = (root, file) => fs.readFileSync(path.join(ROOT, root, "skills/hub", file), "utf8");
const part = (text, title) => (text.split(`\n## ${title}\n`)[1] || "").split("\n## ")[0];

// Stands in for main's plugin.json: a version, or null for a repository that does not answer.
let says = NEW, url;
const server = http.createServer((req, res) => { res.statusCode = says ? 200 : 500; res.end(JSON.stringify({ version: says })); });
test.before(() => new Promise(done => server.listen(0, "127.0.0.1", () => { url = `http://127.0.0.1:${server.address().port}/`; done(); })));
test.after(() => server.close());

// The stand-in client. HOW: "" updates as the real ones do, Codex taking the old copy away; "fails" exits 1; "nothing" exits 0 and changes
// nothing; "hollow" writes its record and no skill; "user" leaves every other scope behind. As `claude session <file> <script> ...` it is a session
// that runs the script once the file is there.
const CLIENT = `#!/usr/bin/env node
const fs = require("fs"), path = require("path"), { CACHE, LOG, HOW, TO } = process.env, name = path.basename(process.argv[1]), a = process.argv.slice(2);
if (a[0] === "session") { while (!fs.existsSync(a[1])) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50); process.exit(require("child_process").spawnSync(process.execPath, a.slice(2), { stdio: "inherit" }).status); }
fs.appendFileSync(LOG, [name, ...a].join(" ") + "\\n");
if (HOW === "fails") { console.error("fatal: unable to access the marketplace"); process.exit(1); }
if (HOW === "nothing" || a[1] === "marketplace") process.exit(0);
const old = path.join(CACHE, "${OLD}"), to = path.join(CACHE, TO), scope = a[a.indexOf("--scope") + 1];
if (!fs.existsSync(to)) { fs.cpSync(old, to, { recursive: true }); fs.writeFileSync(path.join(to, "skills/hub/VERSION"), TO + "\\n"); }
if (HOW === "hollow") fs.rmSync(path.join(to, "skills"), { recursive: true, force: true });
if (name === "codex") { fs.rmSync(old, { recursive: true }); process.exit(0); }
const file = path.join(CACHE, "../../../installed_plugins.json"), all = JSON.parse(fs.readFileSync(file, "utf8"));
for (const p of all.plugins[a[2]]) if (p.scope === scope && (!p.projectPath || p.projectPath === process.cwd()) && (HOW !== "user" || scope === "user")) Object.assign(p, { version: TO, installPath: to });
fs.writeFileSync(file, JSON.stringify(all));
`;

// Says of any process that it is a client that began in the year BEGAN: 2001 is before every install here, 2099 after it. Without one it says nothing.
const PS = '#!/bin/sh\n[ -n "$BEGAN" ] && echo "    1 Thu Jan  1 00:00:00 $BEGAN ${CLIENT:-/Applications/The App/claude}"\n', BEFORE = { BEGAN: "2001" }, AFTER = { BEGAN: "2099" };

// One computer: a home of one client that holds the old version in each scope, a repository, and the folder of its hubs.
function lab(t, root, client = "claude", scopes = () => [{ scope: "user" }]) {
  const top = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "vera-first-"))), at = (...p) => path.join(top, ...p);
  t.after(() => fs.rmSync(top, { recursive: true, force: true }));
  const plugin = root ? "vera-canary" : "vera", cache = at("home/plugins/cache/mco", plugin), hubs = at("ws/app", root ? "_hub-canary" : "_hub"), scripts = at("home/plugins/cache/mco", plugin, OLD, "skills/hub/scripts");
  const put = (file, text) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); };
  for (const f of ["latest", "updatefirst", "findhub", "statefile"].map(n => `${n}.cjs`)) { const from = path.join(ROOT, root, "skills/hub/scripts", f); if (fs.existsSync(from)) put(path.join(scripts, f), fs.readFileSync(from)); }
  put(path.join(scripts, "../VERSION"), `${OLD}\n`), put(path.join(cache, OLD, ".claude-plugin/plugin.json"), "{}"), put(at("log"), ""), fs.mkdirSync(at("ws/app/main"), { recursive: true });
  if (client === "codex") put(at("home/config.toml"), "");
  else put(at("home/plugins/known_marketplaces.json"), "{}"), put(at("home/plugins/installed_plugins.json"), JSON.stringify({ version: 2, plugins: { [`${plugin}@mco`]: scopes(at("ws/app")).map(s => ({ version: OLD, installPath: path.join(cache, OLD), ...s })) } }));
  put(at("bin", client), CLIENT), put(at("ps/ps"), PS), fs.chmodSync(at("bin", client), 0o755), fs.chmodSync(at("ps/ps"), 0o755);
  const env = { PATH: `${at("ps")}:${at("bin")}:${process.env.PATH}`, HOME: at("user"), VERA_CACHE_DIR: at("cache"), VERA_LATEST_URL: url, VERA_CANARY_LATEST_URL: url, VERA_UPDATE_TIMEOUT_MS: "60000", VERA_UPDATE_STARTED_MS: "300", CACHE: cache, LOG: at("log"), TO: NEW, HOW: "" };
  const answer = (code, out) => ({ code, out, word: out.split(":")[0], ...Object.fromEntries([...out.matchAll(/^(run|then|by hand): (.*)$/gm)].map(m => [m[1], m[2]])) });
  return { top, at, put, cache, hubs, id: `${plugin}@mco`,
    asked: () => fs.readFileSync(at("log"), "utf8").trim().split("\n").filter(Boolean),
    // A session that runs `version` does what a start does first. A line the script printed runs as the hub runs it.
    start: (version, args = [], more = {}, cwd = at("ws/app/main")) => new Promise(done => execFile(process.execPath, [path.join(cache, version, "skills/hub/scripts/updatefirst.cjs"), `${hubs}/`, ...args], { cwd, env: { ...env, ...more }, encoding: "utf8" }, (e, out) => done(answer(e ? e.code : 0, out)))),
    // The same in a real process of that name, and with the ps of this computer.
    session: go => new Promise(done => execFile(at("bin", client), ["session", go, path.join(cache, OLD, "skills/hub/scripts/updatefirst.cjs"), hubs], { cwd: at("ws/app/main"), env: { ...env, PATH: `${at("bin")}:${process.env.PATH}` }, encoding: "utf8" }, (e, out) => done(answer(e ? e.code : 0, out)))),
    shell: (line, more = {}, cwd = at("ws/app/main")) => { const r = spawnSync("/bin/sh", ["-c", line || "false"], { cwd, env: { ...env, ...more }, encoding: "utf8" }); return answer(r.status, r.stdout); } };
}
const update = (id, ...scopes) => ["claude plugin marketplace update mco", ...scopes.map(s => `claude plugin update ${id} --scope ${s}`)];

for (const { name, root } of copies(FEATURE)) {
  test(`${name}: a start installs the newer version without a question, in each scope that is behind here, and the check proves it`, async t => {
    const l = lab(t, root, "claude", repo => [{ scope: "user" }, { scope: "local", projectPath: path.join(repo, "main") }, { scope: "project", projectPath: "/elsewhere" }]);
    const said = await l.start(OLD);
    assert.deepEqual([said.word, said.code, said.run], ["install", 0, update(l.id, "user", "local").join(" && ")], said.out);
    assert.match(said.out, new RegExp(`^install: ${NEW} is out, and this session runs ${OLD}$`, "m"));
    assert.deepEqual(l.asked(), [], "the script itself runs no command of the client");
    l.shell(said.run);
    assert.deepEqual(l.asked(), update(l.id, "user", "local"), "this plugin alone, and nothing of another project");
    const proof = l.shell(said.then);
    assert.deepEqual([proof.word, proof.code], ["installed", 0], proof.out);
  });

  test(`${name}: an install that failed or cannot be proved is a failed update, whatever its commands said, and the next start tries again`, async t => {
    for (const HOW of ["fails", "nothing", "hollow", "user"]) {
      const l = lab(t, root, "claude", () => [{ scope: "user" }, { scope: "local" }]), said = await l.start(OLD);
      l.shell(said.run, { HOW });
      const proof = l.shell(said.then);
      assert.deepEqual([proof.word, proof.code, proof.then, proof["by hand"]], ["failed", 1, undefined, said.run], HOW);
      assert.equal((await l.start(OLD)).word, "install", `${HOW}: no session was opened, so the next one is a first try`);
    }
  });

  test(`${name}: a fresh session that finds the same newer version again reports a failed update and installs nothing by itself`, async t => {
    const l = lab(t, root), said = await l.start(OLD);
    l.shell(said.run);
    const proof = l.shell(said.then), asked = l.asked().length, again = await l.start(OLD, [], AFTER);
    assert.deepEqual([again.word, again.code, again.run], ["failed", 1, undefined], again.out);
    assert.match(again.out, new RegExp(`${NEW} was installed .*this session still runs ${OLD}`));
    says = "0.1.2"; // a release that came out meanwhile makes it no first try
    try { assert.equal((await l.start(OLD, [], AFTER)).word, "failed"); } finally { says = NEW; }
    assert.equal(l.shell(proof.then).word, "failed", "the session that opened it hears the same");
    const more = await l.start(OLD, ["--again"]);
    assert.deepEqual([more.word, l.shell(more.then).word], ["installed", "no sign"], "on the developer's word: it is there, so only a session is missing, and the last one's failure is not its own");
    assert.equal(l.asked().length, asked);
  });

  test(`${name}: a session from before the update is no second try, and ends no other session's wait`, async t => {
    const l = lab(t, root), said = await l.start(OLD);
    l.shell(said.run);
    const { then } = l.shell(said.then), asked = l.asked().length, older = await l.start(OLD, [], BEFORE);
    assert.deepEqual([older.word, older.code, l.shell(then).word], ["installed", 0, "no sign"], older.out);
    assert.equal((await l.start(OLD, [], BEFORE)).word, "failed", "once for each: a client that serves several sessions would open them for ever");
    for (const more of [{}, { BEGAN: "2002", CLIENT: "/bin/zsh" }, { BEGAN: "2003", CLIENT: "codex app-server" }]) assert.equal((await l.start(OLD, [], more)).word, "failed", "nothing says when this one began");
    assert.deepEqual([l.shell(then).word, l.asked().length], ["no sign", asked], "none of them is the session that one waits for, and none installs");
    await l.start(NEW);
    assert.equal(l.shell(then).word, "started");
  });

  test(`${name}: when a session began is read from the client's own process`, async t => {
    const l = lab(t, root), go = l.at("go"), older = l.session(go), tick = () => new Promise(done => setTimeout(done, 1100)), said = await l.start(OLD); // ps counts in seconds
    await tick(), l.shell(said.run);
    const { then } = l.shell(said.then);
    l.put(go, "");
    assert.equal((await older).word, "installed");
    await tick();
    assert.deepEqual([(await l.session(go)).word, l.shell(then).word], ["failed", "failed"], "the fresh one, and the one that waits for it");
  });

  test(`${name}: a linked worktree counts the install of its repository's other checkouts, each updated from its own folder`, async t => {
    const l = lab(t, root, "claude", repo => ["main", "gone"].map(d => ({ scope: "local", projectPath: path.join(repo, d) }))), main = l.at("ws/app/main"), here = l.at("ws/app/it's linked");
    const git = (...a) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...a], { cwd: main, stdio: "ignore" });
    git("init"), git("commit", "--allow-empty", "-m", "first"), git("worktree", "add", "-b", "linked", here), git("worktree", "add", "-b", "gone", l.at("ws/app/gone")), fs.rmSync(l.at("ws/app/gone"), { recursive: true });
    const said = await l.start(OLD, [], {}, here);
    assert.equal(said.run, `claude plugin marketplace update mco && (cd '${main}' && claude plugin update ${l.id} --scope local)`, said.out);
    l.shell(said.run, {}, here);
    const proof = l.shell(said.then, {}, here);
    assert.equal(proof.word, "installed", proof.out);
    assert.equal((await l.start(OLD, [], AFTER, main)).word, "failed", "one record for the repository, in whichever checkout the new session starts");
  });

  test(`${name}: what the developer runs by hand names the folder of each install, in whichever checkout it is read`, async t => {
    const l = lab(t, root, "claude", repo => [{ scope: "user" }, { scope: "local", projectPath: path.join(repo, "main") }]), main = l.at("ws/app/main"), here = l.at("ws/app/linked");
    for (const a of [["init"], ["-c", "user.name=t", "-c", "user.email=t@t", "commit", "--allow-empty", "-m", "first"], ["worktree", "add", here]]) execFileSync("git", a, { cwd: main, stdio: "ignore" });
    const said = await l.start(OLD), [refresh, user, local] = update(l.id, "user", "local"), hand = [refresh, user, `(cd '${main}' && ${local})`].join(" && ");
    assert.equal(said.run, [refresh, user, local].join(" && "), "the hub runs it in this folder");
    assert.equal(l.shell(said.then)["by hand"], hand);
    l.shell(said.run), l.shell(said.then);
    assert.equal((await l.start(OLD, [], BEFORE, here)).word, "installed", "nothing is behind any more");
    assert.equal((await l.start(OLD, [], AFTER, here))["by hand"], hand);
  });

  test(`${name}: an update in one repository makes no start in another one a second try`, async t => {
    const l = lab(t, root, "claude", repo => [{ scope: "user" }, { scope: "local", projectPath: path.join(repo, "../other") }]), said = await l.start(OLD), other = l.at("ws/other");
    l.shell(said.run), l.shell(said.then), fs.mkdirSync(other);
    const there = await l.start(OLD, [], AFTER, other);
    assert.deepEqual([there.word, there.run], ["install", update(l.id, "local").join(" && ")], there.out);
  });

  test(`${name}: a record that cannot be used is none`, async t => {
    const l = lab(t, root), file = path.join(path.dirname((await l.start(OLD)).then.match(/'(.*)'/)[1]), "update.json");
    for (const text of ["{}", "null", "{", '{"version":"0.1.1"}', '{"version":"new","root":"/","cwd":"/","hand":"x"}']) { l.put(file, text); assert.equal((await l.start(OLD)).word, "install", text); }
    const { then } = await l.start(OLD);
    l.put(file, "{}");
    assert.deepEqual([l.shell(then).word, l.shell(then).code], ["failed", 1]);
  });

  test(`${name}: a session on the new version starts at once, and the one that opened it sees that`, async t => {
    const l = lab(t, root), said = await l.start(OLD);
    l.shell(said.run);
    const { then } = l.shell(said.then);
    assert.deepEqual([l.shell(then).word, l.shell(then).code], ["no sign", 1]);
    assert.deepEqual(await l.start(NEW), { code: 0, out: "", word: "" });
    assert.deepEqual([l.shell(then).word, l.shell(then).code], ["started", 0]);
    assert.equal((await l.start(OLD)).word, "installed", "a session from before the update installs nothing: it only opens a new one");
  });

  test(`${name}: a release that came out while the new session opened takes nothing from that sign, and is installed in turn`, async t => {
    const l = lab(t, root);
    l.shell((await l.start(OLD)).run);
    const { then } = await l.start(OLD), waits = new Promise(done => execFile("/bin/sh", ["-c", then], { env: { PATH: process.env.PATH, VERA_UPDATE_STARTED_MS: "60000" }, encoding: "utf8" }, (e, out) => done(out)));
    for (let k = 0; k < 2; k++) await l.start(OLD, [], { VERA_UPDATE_CHECK: "0" }); // gives the wait the time to begin
    says = "0.1.2";
    try { assert.equal((await l.start(NEW)).word, "install"); } finally { says = NEW; }
    assert.match(await waits, /^started: /);
    assert.equal(l.shell(then).word, "started", "also where the wait begins only after that");
  });

  test(`${name}: of two sessions that update at once each proves its own install, and the record is never read half written`, async t => {
    const l = lab(t, root), [one, two] = [await l.start(OLD), await l.start(OLD)];
    l.shell(one.run), l.shell(one.then), await l.start(NEW);
    const proof = l.shell(two.then);
    assert.equal(proof.word, "installed", proof.out);
    assert.equal(l.shell(proof.then).word, "no sign", "the first one's session is no sign of the second one's");
    const dir = path.dirname(proof.then.match(/'(.*)'/)[1]), file = path.join(dir, "update.json"), inode = fs.statSync(file).ino;
    await l.start(OLD, [], AFTER);
    assert.notEqual(fs.statSync(file).ino, inode, "put in place whole");
    assert.deepEqual(fs.readdirSync(dir).sort(), ["latest.cjs", "update.json", "updatefirst.cjs"]);
  });

  test(`${name}: no lookup is no failure, and neither is a copy that is current`, async t => {
    const l = lab(t, root), nothing = { code: 0, out: "", word: "" };
    assert.deepEqual(await l.start(OLD, [], { VERA_UPDATE_CHECK: "0" }), nothing);
    for (const v of [null, OLD, "0.0.9"]) { says = v; try { assert.deepEqual(await l.start(OLD), nothing, String(v)); } finally { says = NEW; } }
    assert.equal((await l.start(OLD)).word, "install", "the same copy with an answer");
  });

  test(`${name}: without a place for its record it installs nothing, since nothing would stop a second try`, async t => {
    const l = lab(t, root);
    l.put(l.at("cache"), "a file");
    const said = await l.start(OLD);
    assert.deepEqual([said.word, said.code, said.run], ["failed", 1, undefined], said.out);
  });

  test(`${name}: in Codex the check outlives the folder that the update takes away`, async t => {
    const l = lab(t, root, "codex"), said = await l.start(OLD);
    assert.equal(said.run, `codex plugin marketplace upgrade mco && codex plugin add ${l.id}`);
    l.put(path.join(l.cache, "0.0.9/skills/hub/VERSION"), "0.0.9\n"); // a folder an older update left: Codex loads the newest
    l.shell(said.run);
    assert.deepEqual([fs.existsSync(path.join(l.cache, OLD)), l.shell(said.then).word], [false, "installed"]);
    const failed = lab(t, root, "codex"), line = await failed.start(OLD);
    failed.shell(line.run, { HOW: "nothing" });
    assert.equal(failed.shell(line.then).word, "failed");
  });

  test(`${name}: in Codex another open hub of any repository makes it a question, and in Claude Code none does`, async t => {
    const hub = (l, dir, state) => l.put(path.join(dir, state === undefined ? "spec.md" : "state.js"), `window.HUB_STATE = ${JSON.stringify(state)};\n`);
    const l = lab(t, root, "codex"), kind = path.basename(l.hubs);
    hub(l, path.join(l.hubs, "done"), { closed: true }), hub(l, path.join(l.hubs, "mine"));
    assert.equal((await l.start(OLD)).word, "install", "a closed hub and a prepared one lose nothing");
    for (const dir of [path.join(l.hubs, "night"), l.at("ws/other", kind, "night"), l.at("user/orca/workspaces/third", kind, "night"), l.at("user/.vera/workspaces/app", kind, "night"), l.at("ws/other", kind, "unreadable"), l.at("ws/other", kind, "saved")]) {
      hub(l, dir, { closed: false });
      if (dir.endsWith("saved")) fs.renameSync(path.join(dir, "state.js"), path.join(dir, "state.good.js"));
      if (dir.endsWith("unreadable")) fs.rmSync(path.join(dir, "state.js")), fs.mkdirSync(path.join(dir, "state.js")); // it may be open
      const said = await l.start(OLD);
      assert.deepEqual([said.word, said.code, said.run], ["ask", 0, `codex plugin marketplace upgrade mco && codex plugin add ${l.id}`], said.out);
      l.shell(said.run, { HOW: "nothing" });
      assert.equal(l.shell(said.then).word, "failed", "after a yes the install is proved as well");
      assert.ok(said.out.includes(dir) && new RegExp(`^update: Vera (Canary )?${NEW.replaceAll(".", "\\.")} is out; `, "m").test(said.out), said.out);
      fs.rmSync(dir, { recursive: true });
    }
    const c = lab(t, root);
    hub(c, path.join(c.hubs, "night"), { closed: false });
    assert.equal((await c.start(OLD)).word, "install");
  });

  test(`${name}: in Codex an open hub that runs from a copy of its own loses nothing, so it makes no question`, async t => {
    const l = lab(t, root, "codex"), own = l.at("copies/0.1.0/hub"), hub = (name, state) => l.put(path.join(l.hubs, name), `window.HUB_STATE = ${JSON.stringify({ closed: false, ...state })};\n`);
    hub("night/state.js", { skill: own }), hub("saved/state.good.js", { skill: own });
    assert.equal((await l.start(OLD)).word, "ask", "the copy it names is not there");
    l.put(path.join(own, "SKILL.md"), "x");
    assert.equal((await l.start(OLD)).word, "install");
    hub("older/state.js", {});
    const said = await l.start(OLD);
    assert.deepEqual([said.word, said.out.match(/another hub is open: (.*)/)[1]], ["ask", path.join(l.hubs, "older")], "only the one without a copy is named");
  });

  test(`${name}: what the check needs is written again where a read-only file of an earlier start stands`, async t => {
    const l = lab(t, root);
    for (const f of ["updatefirst.cjs", "latest.cjs"]) fs.chmodSync(path.join(l.cache, OLD, "skills/hub/scripts", f), 0o444); // as in a hub's own copy
    assert.deepEqual([(await l.start(OLD)).word, (await l.start(OLD)).word], ["install", "install"]);
  });

  test(`${name}: a copy that no client installed is a question, since no command of a client updates it`, async t => {
    const l = lab(t, root), to = l.at("src/checkout");
    fs.cpSync(path.join(l.cache, OLD), to, { recursive: true });
    const r = await new Promise(done => execFile(process.execPath, [path.join(to, "skills/hub/scripts/updatefirst.cjs"), l.hubs], { env: { PATH: process.env.PATH, VERA_CACHE_DIR: l.at("cache"), VERA_LATEST_URL: url, VERA_CANARY_LATEST_URL: url, VERA_UPDATE_TIMEOUT_MS: "60000" }, encoding: "utf8" }, (e, out) => done(out)));
    assert.match(r, /^ask: .*\nupdate: .*\nrun: .*\nthen: /);
    const proof = () => l.shell(r.match(/^then: (.*)$/m)[1]).word, was = proof();
    l.put(path.join(to, "skills/hub/VERSION"), NEW);
    assert.deepEqual([was, proof()], ["failed", "installed"], "by the version of this copy, not by what the client holds");
  });

  const steps = () => part(doc(root, "references/update.md"), "Before a new hub starts");
  for (const [rule, ...words] of [
    ["a new hub installs and asks nothing, at every level", /no `state\.js` starts on the newest version: you install it first, tell the developer, and ask nothing, at every level/, /^\| `install:` \| Say in one sentence which version you install.*Then run the command after `run:` as it is written and no other/m],
    ["the exit of a command proves nothing", /^\| `install:` .*whatever the first one printed: only its `installed:` proves an install/m],
    ["a discussion is written down before anything is installed", /\*\*This session holds more than the skill's line\*\* .*install nothing yet\. Prepare the hub first \(\[handover\.md\]\(handover\.md\), "Preparing the hub"\)/, /A session that was started with that line alone runs the script at once, before it asks, writes or takes anything/],
    ["the old session starts nothing, and opens one with its own line", /You hold the old text, so you start nothing any more: no spec, no plan, no Run, no worker/, /passes on that line, word for word/, /On the Claude app, `title` is "Hub" and `name` is `hub` when no feature is named yet/, /`no sign:`.*look at what it shows/, /After an update this session never takes the hub itself, also when a launch failed and the developer asks for it.*give them the line for a new session instead/],
    ["a failed update starts nothing and offers another try, and hides no way on", /\*\*When the update failed\*\*, no hub starts: write no `spec\.md`, create no Run, start no worker and launch nothing/, /ask whether to try again\. On their yes run `updatefirst\.cjs` with `--again`/, /`by hand:`.*`VERA_UPDATE_CHECK=0`.*theirs: never set it, and never start without the update, for them/],
    ["a question is left for the two cases the script names", /^\| `ask:` \| Ask as "Asking" says, and say the reason it names\. On a yes go on as `install:` says, from `run:` on: a failed update starts nothing here either\. Only a no goes on by "A no, or a failed update"\. A session that hands the hub over leaves the question to the one that takes it, and launches that one/m],
  ]) test(`${name}: the steps say it: ${rule}`, () => { for (const w of words) assert.match(steps(), w); });

  test(`${name}: every place that starts a hub sends it there, and no sentence says that a start asks`, () => {
    const skill = doc(root, "SKILL.md"), hand = doc(root, "references/handover.md"), stage = part(doc(root, "references/staging.md"), "Starting a stage"), text = doc(root, "references/update.md");
    const find = skill.split("\n").find(l => l.startsWith("1. **Find the hub.**")), newer = skill.split("\n").find(l => l.startsWith("**A newer Vera.**"));
    assert.match(find, /run the preflight and `updatefirst\.cjs` below and go on by/);
    assert.match(find, /On its `ok:` line, run `node <this skill's folder>\/scripts\/updatefirst\.cjs <root>\/_hub(-canary)?\/` and handle what it prints/);
    assert.doesNotMatch(find, /latest\.cjs/);
    assert.match(newer, /^\*\*A newer Vera\.\*\* A new hub starts on it: .*\[references\/update\.md\]\(references\/update\.md\), "Before a new hub starts"/);
    assert.match(part(hand, "Preparing the hub"), /^3\. Install a newer Vera first when one is out \(\[update\.md\]\(update\.md\), "Before a new hub starts"\): while that fails, launch nothing\. Then launch the session/m);
    assert.match(hand, /^\| The developer wants the hub in this session \| Stay.*With a newer Vera out.*prepare it and hand it over after all, and say why/m);
    assert.match(stage.trim(), /^\*\*The newest Vera first\.\*\* Before you ask, write or take anything for a later stage, run the preflight and `updatefirst\.cjs`/);
    assert.match(text, /^Read this when `latest\.cjs` prints an `update:` line at a resume .*It never blocks a hub that has a `state\.js`\.$/m);
    assert.match(part(text, "Asking"), /^\nThis is for a resume, and for a start where `updatefirst\.cjs` printed `ask:`\./);
    const asks = /(new hub|start)[^.|]*\bask(s|ed)? (whether|if) to update|does not run `latest\.cjs`|never blocks the hub\b(?!:)/;
    for (const f of ["SKILL.md", ...["update", "start", "handover", "staging", "doctor", "codex", "claude-app"].map(n => `references/${n}.md`)]) assert.doesNotMatch(doc(root, f), asks, f);
  });

  test(`${name}: a resume and an update asked for on the dashboard read as before`, () => {
    const lines = (file, pick) => pick(unchannel(doc(root, file)).replaceAll("_hub-canary", "_hub")).split("\n"), stable = (file, pick) => pick(doc("", file)).split("\n");
    const resume = t => t.split("\n").filter(l => l.includes("before `run-use`. Then run `node <this skill's folder>/scripts/latest.cjs`")).join("\n"), board = t => part(t, "An update asked for on the dashboard");
    assert.ok(resume(doc(root, "SKILL.md")), "the resume looks as today");
    assert.deepEqual(lines("SKILL.md", resume), stable("SKILL.md", resume));
    assert.match(part(doc(root, "references/update.md"), "Asking"), /ask whether to update now, and run the commands only on their yes/);
    const now = lines("references/update.md", board); // settings-update names another place for the button, in the first paragraph
    assert.deepEqual(stable("references/update.md", board).filter(l => !now.includes(l)).map(l => l.slice(0, 26)).filter(l => l !== "A hub that runs for days h"), []);
  });
}

test("Stable has none of it before a promotion", () => {
  const has = [fs.existsSync(path.join(ROOT, "skills/hub/scripts/updatefirst.cjs")), ...["SKILL.md", "references/update.md", "references/handover.md", "references/staging.md"].map(f => doc("", f).includes("updatefirst.cjs"))];
  assert.deepEqual(has, has.map(() => stableHas(FEATURE)));
});

whileExperiment(FEATURE, "the patch applies to Stable alone, changes these files and no other, and the preview's guide says what it is", () => {
  const r = spawnSync(process.execPath, [path.join(ROOT, "tools/package-canary.cjs"), "--promotion", FEATURE], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual([...r.stdout.matchAll(/^diff --git a\/skills\/hub\/(\S+)/gm)].map(m => m[1]), ["SKILL.md", "references/handover.md", "references/staging.md", "references/update.md", "scripts/updatefirst.cjs"]);
  const skill = r.stdout.split("\ndiff --git ")[0].split("\n@@").slice(1).join("\n").split("\n"), bytes = sign => skill.filter(l => l[0] === sign).reduce((n, l) => n + Buffer.byteLength(l), 0);
  assert.ok(bytes("+") <= bytes("-"), `SKILL.md pays for its pointer: ${bytes("+")} for ${bytes("-")}`);
  assert.match(fs.readFileSync(path.join(ROOT, "canary/README.md"), "utf8"), /^`update-first` .*It helps when /m);
});
