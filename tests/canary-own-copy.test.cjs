"use strict";
// own-copy: a hub runs from a copy of the skill that no client knows, so a client's update takes nothing from under it. `owncopy.cjs` runs as a process
// from a plugin cache of the test's own, with the copies, the home folder and the hub folders in one temp folder: nothing of this computer is read or
// written. A module loaded before the script ends it at a chosen step, lets a step fail, or changes the source while it is read.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const { execFile, execFileSync, spawnSync } = require("node:child_process");
const { copies, stableHas, whileExperiment } = require("./channel.cjs");

const FEATURE = "own-copy", ROOT = path.join(__dirname, ".."), OLD = "0.1.0", NEW = "0.1.1";
const doc = (root, file) => fs.readFileSync(path.join(ROOT, root, "skills/hub", file), "utf8");
let url;
const server = http.createServer((req, res) => res.end(JSON.stringify({ version: NEW })));
test.before(() => new Promise(done => server.listen(0, "127.0.0.1", () => { url = `http://127.0.0.1:${server.address().port}/`; done(); })));
test.after(() => server.close());

// Loaded before the script: DO says what happens at the AT-th step that changes the disk.
const STEPS = `const fs = require("fs"), path = require("path"), { DO, AT, FROM, OTHER } = process.env; let n = 0, rival;
const other = () => require("child_process").execFileSync(process.execPath, [path.join(FROM, "scripts/owncopy.cjs"), FROM], { cwd: OTHER, env: { ...process.env, DO: "", ORCA_TERMINAL_HANDLE: "term_9" } });
for (const name of ["mkdirSync", "writeFileSync", "copyFileSync", "chmodSync", "renameSync", "rmSync"]) {
  const real = fs[name];
  fs[name] = function (...a) {
    const aside = name === "renameSync" && path.basename(a[1]).startsWith(".old-") && !path.basename(a[0]).startsWith(".");
    if (aside && DO === "before") other();
    if (aside && DO === "after") return Reflect.apply(real, this, a), other();
    if (DO === "rival" && !rival && name === "renameSync" && path.basename(a[0]).startsWith(".new-")) rival = true, other();
    if (DO === "mark" && name === "rmSync" && path.basename(a[0]).startsWith(".used-")) other();
    if (++n === Number(AT)) {
      if (DO === "kill") process.kill(process.pid, "SIGKILL");
      if (DO === "change") fs.appendFileSync(path.join(FROM, "references/a.md"), "more");
      if (DO === "gone") fs.renameSync(path.join(FROM, "../.."), path.join(FROM, "../../../.taken-" + process.pid));
      if (/^E/.test(DO) && name === "writeFileSync") real(a[0], ""); // the file is there by now
      if (/^E/.test(DO)) throw Object.assign(Error(DO + ": no"), { code: DO });
    }
    return Reflect.apply(real, this, a);
  };
}
process.on("exit", () => { if (process.env.COUNT) require("fs").appendFileSync(process.env.COUNT, String(n)); });`;

// Every file under a folder with what it holds.
const held = dir => Object.fromEntries(fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter(e => e.isFile()).map(e => path.join(e.parentPath, e.name)).sort().map(f => [path.relative(dir, f), fs.readFileSync(f, "base64")]));

// One computer with a client that holds the old version: the whole skill, or with `small` a few files that are copied in few steps.
function lab(t, root, { client = "claude", small = true } = {}) {
  const top = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "vera-own-"))), at = (...p) => path.join(top, ...p), plugin = root ? "vera-canary" : "vera";
  t.after(() => { spawnSync("chmod", ["-R", "u+w", top]); fs.rmSync(top, { recursive: true, force: true }); });
  const put = (file, text) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); };
  const cache = at("home/plugins/cache/mco", plugin), skill = v => path.join(cache, v, "skills/hub"), kind = root ? "_hub-canary" : "_hub";
  const install = v => {
    if (small) for (const f of ["scripts/owncopy.cjs", "scripts/latest.cjs", "scripts/statefile.cjs"]) put(path.join(skill(v), f), fs.existsSync(path.join(ROOT, root, "skills/hub", f)) ? doc(root, f) : "");
    else fs.cpSync(path.join(ROOT, root, "skills/hub"), skill(v), { recursive: true });
    if (small) put(path.join(skill(v), "SKILL.md"), `text of ${v}`), put(path.join(skill(v), "references/a.md"), "a"), put(path.join(skill(v), "templates/state.js"), "s");
    put(path.join(skill(v), "VERSION"), `${v}\n`), put(path.join(cache, v, ".claude-plugin/plugin.json"), "{}");
  };
  install(OLD), put(at("steps.cjs"), STEPS), fs.mkdirSync(at("ws/app/main"), { recursive: true });
  if (client === "codex") put(at("home/config.toml"), `[plugins."${plugin}@mco"]\nenabled = true\n`);
  else put(at("home/plugins/known_marketplaces.json"), "{}"), put(at("home/plugins/installed_plugins.json"), JSON.stringify({ version: 2, plugins: { [`${plugin}@mco`]: [{ scope: "user", version: OLD, installPath: path.join(cache, OLD) }] } }));
  const place = at("copies", plugin), copy = v => path.join(place, v, "hub");
  const env = { PATH: `${path.dirname(process.execPath)}:/usr/bin:/bin`, HOME: at("user"), VERA_SKILLS_DIR: at("copies"), VERA_CACHE_DIR: at("cache"), VERA_TEST_PID: process.env.VERA_TEST_PID, VERA_LATEST_URL: url, VERA_CANARY_LATEST_URL: url, VERA_UPDATE_TIMEOUT_MS: "60000",
    ORCA_TERMINAL_HANDLE: "term_1", [client === "codex" ? "CODEX_HOME" : "CLAUDE_CONFIG_DIR"]: at("home") };
  const node = (args, more = {}, cwd = at("ws/app/main")) => new Promise(done => execFile(process.execPath, [...(more.DO || more.COUNT ? ["--require", at("steps.cjs")] : []), ...args], { cwd, env: { ...env, ...more }, encoding: "utf8" },
    (e, out, err) => done({ code: e ? e.code ?? e.signal : 0, out: out.trim(), err, word: out.split(":")[0] })));
  return { top, at, put, install, skill, cache, place, copy, node,
    start: (v = OLD, more = {}, text = skill(v), cwd) => node([path.join(skill(v), "scripts/owncopy.cjs"), text], more, cwd),
    // The hub folder of a hub that runs from the copy of `v`, in a workspace of this computer or anywhere.
    hub: (name, v, state = {}, dir = at("user/orca/workspaces/app", kind, name)) => { put(path.join(dir, "state.js"), `window.HUB_STATE = ${JSON.stringify({ closed: false, ...(v && { skill: copy(v) }), ...state })};\n`); return dir; },
    close: (hub, v = OLD) => { fs.writeFileSync(path.join(hub, "state.js"), fs.readFileSync(path.join(hub, "state.js"), "utf8").replace('"closed":false', '"closed":true')); return node([path.join(copy(v), "scripts/owncopy.cjs"), "--closed", hub]); },
    unmark: () => fs.readdirSync(place).filter(n => n.startsWith(".used-")).forEach(n => fs.rmSync(path.join(place, n))),
    there: () => (fs.existsSync(place) ? fs.readdirSync(place).sort() : []).filter(n => !n.startsWith(".used-")), // the copies, and what a run left
    whole: v => assert.deepEqual(held(copy(v)), held(skill(v))) };
}

for (const { name, root } of copies(FEATURE)) {
  test(`${name}: with the client's folder deleted right after the start, all that the hub reads later is there, and finds what stands beside it`, async t => {
    const l = lab(t, root, { client: "codex", small: false }), from = held(l.skill(OLD)), said = await l.start();
    assert.deepEqual([said.out, said.code], [`copy: ${l.copy(OLD)}`, 0], said.err);
    fs.rmSync(path.join(l.cache, OLD), { recursive: true });
    assert.deepEqual(held(l.copy(OLD)), from, "every reference, script and template");
    for (const f of fs.readdirSync(path.join(l.copy(OLD), "scripts"))) {
      const r = spawnSync(process.execPath, ["-e", "const M = require('module'), r = M._resolveFilename; M._resolveFilename = function (q, ...a) { if (q[0] === '.') r.call(this, q, ...a); return r.call(this, q, ...a); }; for (const m of require('fs').readFileSync(process.argv[1], 'utf8').matchAll(/require\\(\"(\\.[^\"]+)\"\\)/g)) require.resolve(require('path').resolve(process.argv[1], '..', m[1]));", path.join(l.copy(OLD), "scripts", f)], { encoding: "utf8" });
      assert.equal(r.status, 0, `${f} finds each script it loads: ${r.stderr}`);
    }
    const hub = l.hub("night", OLD, { v: 2, lanes: [], workers: [], decisions: [], log: [] });
    assert.match((await l.node([path.join(l.copy(OLD), "scripts/statecheck.cjs"), hub])).out, /^ok: /, "a script that loads a template");
    assert.match((await l.node([path.join(l.copy(OLD), "scripts/protocolhash.cjs")])).out, /^[0-9a-f]{40}$/, "a script that reads the references");
  });

  test(`${name}: the copy is read-only, but what the hub copies out of it can be written`, async t => {
    const l = lab(t, root);
    await l.start();
    for (const f of ["SKILL.md", "scripts/latest.cjs", "references/a.md", "../origin.json"]) assert.throws(() => fs.appendFileSync(path.join(l.copy(OLD), f), "x"), { code: "EACCES" }, f);
    for (const d of ["..", ".", "scripts", "templates"]) assert.throws(() => fs.writeFileSync(path.join(l.copy(OLD), d, "new"), "x"), { code: "EACCES" }, d);
    for (let k = 0; k < 2; k++) execFileSync("cp", [path.join(l.copy(OLD), "templates/state.js"), l.at("state.js")]); // a resume copies over the first one
    fs.appendFileSync(l.at("state.js"), "x");
  });

  test(`${name}: a copy that is cut off at any step is none, and the next start makes a whole one and clears up`, async t => {
    const l = lab(t, root);
    await l.start(OLD, { COUNT: l.at("count") });
    const steps = Number(fs.readFileSync(l.at("count"), "utf8"));
    assert.ok(steps > 12, `${steps} steps`);
    for (let k = 1; k <= steps; k++) {
      spawnSync("chmod", ["-R", "u+w", l.at("copies")]), fs.rmSync(l.at("copies"), { recursive: true, force: true });
      assert.equal((await l.start(OLD, { DO: "kill", AT: String(k) })).code, "SIGKILL", `step ${k}`);
      if (fs.existsSync(path.join(l.place, OLD))) l.whole(OLD);
      assert.equal((await l.start()).out, `copy: ${l.copy(OLD)}`, `after step ${k}`);
      l.whole(OLD), assert.deepEqual(l.there(), [OLD], `nothing is left of step ${k}`);
    }
  });

  test(`${name}: with no room, no right to write, or a source that changes meanwhile, the hub runs from the client's folder and is told why`, async t => {
    for (const [DO, why] of [["ENOSPC", /ENOSPC/], ["EACCES", /EACCES/], ["change", /changed while it was read/]]) for (const AT of ["2", "3", "6", "9"]) {
      const l = lab(t, root), said = await l.start(OLD, { DO, AT, FROM: l.skill(OLD) });
      assert.deepEqual([said.word, said.code, said.out.split("\n").length], ["client", 0, 1], `${DO} at ${AT}: ${said.out}${said.err}`);
      assert.ok(said.out.startsWith(`client: ${l.skill(OLD)}: `) && why.test(said.out), said.out);
      assert.equal(fs.existsSync(l.at("copies")), false, `${DO} at ${AT} leaves nothing, no mark either`);
    }
    const l = lab(t, root);
    l.put(l.at("copies"), "a file");
    assert.equal((await l.start()).word, "client");
  });

  test(`${name}: of starts at one moment each ends with the same whole copy`, async t => {
    const l = lab(t, root, { small: false }), all = await Promise.all([1, 2, 3, 4].map(() => l.start()));
    assert.deepEqual(all.map(r => r.out), all.map(() => `copy: ${l.copy(OLD)}`));
    l.whole(OLD), assert.deepEqual(l.there(), [OLD]);
  });

  test(`${name}: a copy with a changed, a missing or an added file is not used, and is replaced only when no open hub names it and nothing of others is in it`, async t => {
    for (const [what, harm] of [["changed", c => fs.writeFileSync(path.join(c, "SKILL.md"), "TEXT of 0.1.0")], ["missing", c => fs.rmSync(path.join(c, "references/a.md"))], ["added", c => fs.writeFileSync(path.join(c, "references/mine.md"), "x")], ["linked", c => (fs.rmSync(path.join(c, "SKILL.md")), fs.symlinkSync(__filename, path.join(c, "SKILL.md")))]]) {
      const l = lab(t, root), other = l.at("ws/other");
      fs.mkdirSync(other, { recursive: true }), assert.equal((await l.start(OLD, {}, l.skill(OLD), other)).word, "copy");
      spawnSync("chmod", ["-R", "u+w", l.copy(OLD)]), harm(l.copy(OLD));
      const now = held(l.copy(OLD)), own = what === "added" || what === "linked";
      assert.equal((await l.start()).word, "client", `${what}, and another session that starts holds it`);
      const hub = l.hub("night", OLD);
      l.unmark();
      assert.match((await l.start()).out, /^client: /, `${what}, and an open hub names it`);
      assert.deepEqual(held(l.copy(OLD)), now, what);
      fs.rmSync(hub, { recursive: true }), l.unmark();
      assert.equal((await l.start()).word, own ? "client" : "copy", what);
      if (own) assert.deepEqual(held(l.copy(OLD)), now, what); else l.whole(OLD);
    }
  });

  test(`${name}: with a newer version beside the text of an older one the hub reads the copy's text first`, async t => {
    const l = lab(t, root, { client: "codex" });
    l.install(NEW);
    const text = l.skill(OLD), same = await l.start(NEW), said = await l.start(NEW, {}, text);
    assert.deepEqual([same.out, said.out.split("\n")[0]], [`copy: ${l.copy(NEW)}`, `copy: ${l.copy(NEW)}`]);
    assert.match(said.out.split("\n")[1], new RegExp(`^read: ${l.copy(NEW)}/SKILL\\.md .*${NEW}.*${OLD}`));
    // The client takes the folder away while it is copied: the one beside it is copied, and its text is read.
    const taken = await l.start(OLD, { DO: "gone", AT: "4", FROM: l.skill(OLD) });
    assert.deepEqual([taken.out, l.there()], [said.out, [NEW]]);
    l.whole(NEW);
    // Made like that, the copy knows the client and the commands of the folder that was copied. One with another origin is not used.
    const m = lab(t, root, { client: "codex" }), file = path.join(m.copy(NEW), "../origin.json"), read = () => JSON.parse(fs.readFileSync(file, "utf8"));
    m.install(NEW), assert.match((await m.start(OLD, { DO: "gone", AT: "4", FROM: m.skill(OLD) })).out, /^copy: .*0\.1\.1\/hub\nread: /);
    const origin = read();
    assert.deepEqual([origin.root, origin.client, origin.update.split(" && ")[0]], [path.join(m.cache, NEW), "codex", "codex plugin marketplace upgrade mco"]);
    fs.chmodSync(file, 0o644), fs.writeFileSync(file, JSON.stringify({ ...origin, client: "" })), m.unmark();
    await m.start(NEW), assert.deepEqual(read(), origin);
    l.put(l.at("none"), "a file");
    assert.match((await l.start(NEW, { VERA_SKILLS_DIR: l.at("none") }, text)).out, /^client: .*\nread: .*0\.1\.1\/skills\/hub\/SKILL\.md /, "without a copy too");
  });

  for (const [client, home, how] of [["claude", "home", ""], ["codex", "home", ""], ["claude", "HOME", ", named in another letter case"]]) test(`${name}: each script that looks at its own folder says the same from the copy as from the folder of ${client}${how}`, async t => {
    const l = lab(t, root, { client, small: false }), both = [l.skill(OLD).replace(l.at("home"), l.at(home)), l.copy(OLD)], said = {};
    if (!fs.existsSync(both[0])) return t.skip("this disk tells letter cases apart");
    const list = l.at("home/plugins/installed_plugins.json"); // the client writes its folder as it was given
    if (how) { fs.writeFileSync(list, fs.readFileSync(list, "utf8").replaceAll(l.at("home"), l.at(home))); const run = l.node; l.node = (args, more, cwd) => run(args, { CLAUDE_CONFIG_DIR: l.at(home), ...more }, cwd); }
    await l.node([path.join(both[0], "scripts/owncopy.cjs"), both[0]]);
    const all = [["latest.cjs"], ["updatefirst.cjs", l.at("ws/app/_hub")], ["doctor.cjs"], ["protocolhash.cjs"], ["preflight.cjs"]].filter(([f]) => fs.existsSync(path.join(l.skill(OLD), "scripts", f)));
    for (const [f, ...args] of all) {
      const [theirs, ours] = [await l.node([path.join(both[0], "scripts", f), ...args]), await l.node([path.join(both[1], "scripts", f), ...args])];
      assert.deepEqual([ours.out, ours.code], [theirs.out, theirs.code], f);
      assert.ok(ours.out, f), said[f] = ours.out;
    }
    const version = dir => execFileSync(process.execPath, ["-e", "console.log(require('fs').readFileSync(process.argv[1], 'utf8').match(/const OWN_VERSION = .*/)[0])", path.join(dir, "templates/sync.cjs")], { encoding: "utf8" });
    assert.equal(version(both[1]), version(both[0]), "the sync knows its version by itself");
    assert.match(said["latest.cjs"], new RegExp(`Update with: ${client} plugin marketplace`));
    // Claude Code keeps the old folder, so its line stays one string when the hub runs from there again; Codex deletes it.
    if (fs.existsSync(path.join(both[0], "scripts/checkturn.cjs"))) assert.equal((await l.node([path.join(both[1], "scripts/allow.cjs"), "turn"])).out, `node "${both[client === "codex" ? 1 : 0]}/scripts/checkturn.cjs"`);
    fs.rmSync(path.join(l.cache, OLD), { recursive: true });
    assert.equal((await l.node([path.join(both[1], "scripts/latest.cjs")])).out, said["latest.cjs"], "also once the client's folder is gone");
  });

  test(`${name}: two clients that hold the same version share no copy, so each hub is told the update of its own client`, async t => {
    const l = lab(t, root), plugin = path.basename(l.cache), codex = l.at("codex/plugins/cache/mco", plugin, OLD), other = l.at("ws/b");
    fs.mkdirSync(other), fs.cpSync(path.join(l.cache, OLD), codex, { recursive: true }), l.put(l.at("codex/config.toml"), "");
    const from = () => l.node([path.join(codex, "skills/hub/scripts/owncopy.cjs"), path.join(codex, "skills/hub")], {}, other), [one, two, again] = [await l.start(), await from(), await from()];
    assert.deepEqual([one.out, two.word, again.out], [`copy: ${l.copy(OLD)}`, "copy", two.out]);
    const said = [];
    for (const r of [one, two]) said.push((await l.node([path.join(r.out.slice(6), "scripts/latest.cjs")])).out.match(/Update with: (\w+)/)[1]);
    assert.deepEqual([said, l.there().length], [["claude", "codex"], 2]);
    const m = lab(t, root), rival = m.at("codex/plugins/cache/mco", plugin, OLD); // the other client's start ends while this one still copies
    fs.cpSync(path.join(m.cache, OLD), rival, { recursive: true }), m.put(m.at("codex/config.toml"), "");
    assert.match((await m.start(OLD, { DO: "rival", FROM: path.join(rival, "skills/hub"), OTHER: m.top })).out, /^copy: .*0\.1\.0-[0-9a-f]{8}\/hub$/);
    assert.deepEqual([m.there().length, fs.readdirSync(m.place).filter(n => /^\.used-0\.1\.0-[0-9a-f]{12}$/.test(n)).length], [2, 1], "and it holds its own alone");
  });

  test(`${name}: the copy that an open hub names or named stays, and the others go at a start and at a close`, async t => {
    const l = lab(t, root), at = l.at("ws/b");
    fs.mkdirSync(at), l.install(NEW);
    await l.start(), await l.start(NEW);
    const [one, two, three] = [l.hub("one", OLD), l.hub("two", OLD), l.hub("three", NEW)];
    const named = (hub, cwd) => l.node([path.join(l.copy(OLD), "scripts/owncopy.cjs"), "--named", hub], {}, cwd);
    for (const hub of [one, two, three]) assert.match((await named(hub)).out, /^ok: /);
    assert.match((await l.close(one)).out, new RegExp(`^stays: ${l.copy(OLD)}`), "another open hub has the same version");
    const last = await l.close(two);
    assert.deepEqual([last.out.split("\n"), l.there()], [[`gone: ${l.copy(OLD)}`, `folder: ${l.skill(OLD)}`], [NEW]], last.err);
    // A hub that changed its version keeps the one before, also where only a saved copy of its state is left.
    await l.start(OLD, {}, l.skill(OLD), at), fs.renameSync(path.join(three, "state.js"), path.join(three, "state.good.js")), l.hub("three", OLD);
    await named(three, at), fs.rmSync(path.join(three, "state.js")), l.hub("three", NEW), await named(three);
    await l.start(NEW);
    assert.deepEqual(l.there(), [OLD, NEW]);
    fs.writeFileSync(path.join(three, "state.good.js"), fs.readFileSync(path.join(three, "state.js"), "utf8").replace(NEW, OLD)), l.unmark(), await l.start(NEW);
    assert.deepEqual(l.there(), [OLD, NEW], "by its saved state alone");
    fs.rmSync(path.join(three, "state.js")), await l.start(NEW);
    assert.deepEqual(l.there(), [OLD, NEW], "saved, not closed");
    fs.rmSync(three, { recursive: true }); // a hub folder that somebody deleted holds nothing
    await l.start(NEW), assert.deepEqual(l.there(), [NEW]);
  });

  test(`${name}: an open hub in a workspace of Orca or of the Claude app holds its copy without a mark, and a hub that is closed or names no copy gets none`, async t => {
    const l = lab(t, root), at = l.at("ws/b"), named = hub => l.node([path.join(l.skill(NEW), "scripts/owncopy.cjs"), "--named", hub]);
    fs.mkdirSync(at), l.install(NEW);
    for (const space of ["orca/workspaces", ".vera/workspaces"]) {
      await l.start();
      const hub = l.hub("one", OLD, {}, l.at("user", space, "app", root ? "_hub-canary" : "_hub", "one"));
      l.unmark(), await l.start(NEW);
      assert.deepEqual(l.there(), [OLD, NEW], space);
      l.hub("one", OLD, { closed: true }, hub), await l.start(NEW);
      assert.deepEqual(l.there(), [NEW], `${space}, closed`);
      assert.deepEqual([(await named(l.hub("shut", NEW, { closed: true }))).word, (await named(l.hub("two", OLD))).word, (await named(l.at("ws/none"))).word], ["refused", "refused", "refused"], "closed, a copy that is not there, no hub");
      fs.rmSync(l.at("user"), { recursive: true });
    }
  });

  test(`${name}: a session gives back its own hold alone, also where another one starts in the same folder`, async t => {
    const l = lab(t, root), hub = l.hub("one", OLD), other = { ORCA_TERMINAL_HANDLE: "term_2" }, run = (...a) => l.node([path.join(l.copy(OLD), "scripts/owncopy.cjs"), ...a], {}, l.top);
    await l.start(), await l.start(OLD, other), l.install(NEW);
    await run("--named", hub);
    assert.match((await l.close(hub)).out, /^stays: /, "neither --named nor --closed took the hold of the other session");
    fs.appendFileSync(path.join(l.skill(OLD), "SKILL.md"), "x");
    assert.equal((await l.start()).word, "client"), await l.start(NEW);
    assert.deepEqual(l.there(), [OLD, NEW], "nor did a start that failed");
    await l.node([path.join(l.copy(OLD), "scripts/owncopy.cjs"), "--named", l.hub("two", OLD)], other), await l.close(l.hub("two", OLD));
    assert.deepEqual(l.there(), [NEW]);
  });

  for (const [DO, when] of [["before", "before a copy is moved aside"], ["after", "after a copy is moved aside"], ["mark", "before an old hold is deleted"]]) test(`${name}: a start that comes in right ${when} keeps a whole copy`, async t => {
    const l = lab(t, root), OTHER = l.at("ws/b");
    fs.mkdirSync(OTHER), await l.start(OLD, { ORCA_TERMINAL_HANDLE: "term_9" }, l.skill(OLD), OTHER), l.install(NEW); // given up days ago, and begun again now
    for (const f of fs.readdirSync(l.place).filter(n => n.startsWith(".used-"))) fs.utimesSync(path.join(l.place, f), new Date(0), new Date(0));
    assert.equal((await l.start(NEW, { DO, FROM: l.skill(OLD), OTHER })).word, "copy");
    l.whole(OLD), assert.deepEqual(l.there(), [OLD, NEW]);
    await l.start(NEW), assert.deepEqual(l.there(), [OLD, NEW], "and its hold is there");
  });

  test(`${name}: a hub folder that cannot be read, or whose place is gone with it, holds its copy; one that is surely deleted does not`, async t => {
    const l = lab(t, root), hub = l.hub("far", OLD, {}, l.at("disk/work/far"));
    await l.start(), l.install(NEW), await l.node([path.join(l.copy(OLD), "scripts/owncopy.cjs"), "--named", path.join(path.dirname(hub), fs.existsSync(path.join(path.dirname(hub), "FAR")) ? "FAR" : "far")]);
    const mark = path.join(l.place, fs.readdirSync(l.place).find(n => n.startsWith(".used-"))), text = fs.readFileSync(mark, "utf8");
    assert.equal(JSON.parse(text).hub, hub, "noted as the disk writes it");
    if (fs.existsSync(path.join(path.dirname(hub), "FAR"))) fs.writeFileSync(mark, text.replace('/far"', '/FAR"')); // and read in any letter case
    await l.start(NEW), assert.deepEqual(l.there(), [OLD, NEW], "in another letter case");
    for (const [what, off, on] of [["no right", () => fs.chmodSync(hub, 0), () => fs.chmodSync(hub, 0o755)], ["no disk", () => fs.renameSync(l.at("disk"), l.at("off")), () => fs.renameSync(l.at("off"), l.at("disk"))]]) {
      off(), await l.start(NEW);
      assert.deepEqual(l.there(), [OLD, NEW], what), on();
    }
    const near = path.join(path.dirname(l.hub("near", OLD)), "locked"); // in a workspace, and nobody noted it
    fs.rmSync(hub, { recursive: true }), fs.rmSync(l.at("user"), { recursive: true }), l.hub("near", OLD, {}, near), fs.chmodSync(path.join(near, "state.js"), 0), await l.start(NEW);
    assert.deepEqual(l.there(), [OLD, NEW], "a state.js that cannot be read"), fs.chmodSync(path.join(near, "state.js"), 0o644), fs.rmSync(near, { recursive: true });
    await l.start(NEW), assert.deepEqual(l.there(), [NEW]);
  });

  test(`${name}: what a dead run left goes, or back to its place when a hub holds it, and a folder of somebody with a like name stays`, async t => {
    const l = lab(t, root), v = n => path.join(l.place, n), id = "999999-0123456789ab";
    await l.start(), l.install(NEW), fs.renameSync(v(OLD), v(`.old-${id}-${OLD}`));
    await l.start(NEW), l.whole(OLD), assert.deepEqual(l.there(), [OLD, NEW], "moved aside when its run died");
    fs.cpSync(v(OLD), v(`.old-${id}-${OLD}`), { recursive: true }), fs.cpSync(v(OLD), v(`.new-${id}`), { recursive: true });
    const stay = [".new-999998-0123456789ab", ".new-999999", `.new-${process.pid}-0123456789ab`, ".old-999999-notes", `.old-${process.pid}-0123456789ab-${OLD}`].sort();
    for (const n of stay) fs.cpSync(v(OLD), v(n), { recursive: true }); // a like name, or of a run that lives
    fs.chmodSync(v(".new-999998-0123456789ab"), 0o755), l.put(v(".new-999998-0123456789ab/mine.md"), "x"), await l.start(NEW);
    assert.deepEqual(l.there(), [...stay, OLD, NEW]);
  });

  test(`${name}: a hub that is closed keeps its copy until it gives it back, or for three days when its session ended before that`, async t => {
    const l = lab(t, root), hub = l.hub("one", OLD);
    await l.start(), l.install(NEW), await l.node([path.join(l.copy(OLD), "scripts/owncopy.cjs"), "--named", hub]);
    l.hub("one", OLD, { closed: true }), await l.start(NEW);
    assert.deepEqual(l.there(), [OLD, NEW], "it still does its last steps");
    const old = h => fs.utimesSync(path.join(h, "state.js"), new Date(0), new Date(0)), far = l.at("elsewhere/far"), two = { ORCA_TERMINAL_HANDLE: "term_2" };
    l.hub("far", OLD, {}, far), await l.start(OLD, two), await l.node([path.join(l.copy(OLD), "scripts/owncopy.cjs"), "--named", far]);
    l.hub("far", OLD, { closed: true }, far), old(far), old(hub), await l.start(NEW); // both closed days ago, and a session still starts
    l.hub("far", OLD, {}, far), await l.node([path.join(l.copy(OLD), "scripts/owncopy.cjs"), "--named", l.hub("two", OLD)], two), await l.close(l.hub("two", OLD));
    assert.deepEqual(l.there(), [OLD, NEW], "one of them was opened again");
    l.hub("far", OLD, { closed: true }, far), old(far), await l.start(NEW);
    assert.deepEqual(l.there(), [NEW]);
  });

  test(`${name}: a session that is still at its questions keeps its copy, a prepared hub names none, and a hub that is not closed gives none back`, async t => {
    const l = lab(t, root), at = l.at("ws/b"), used = () => fs.readdirSync(l.place).filter(n => n.startsWith(".used-"));
    fs.mkdirSync(at), l.install(NEW), l.put(l.at("user/orca/workspaces/app", root ? "_hub-canary" : "_hub", "ready/spec.md"), "x");
    await l.start(), await l.start(NEW, {}, l.skill(NEW), at);
    assert.deepEqual(l.there(), [OLD, NEW], "the start of another hub takes nothing from it");
    l.put(path.join(l.place, `.used-${OLD}-0123456789ab`), ""); // of a start that was cut off while it wrote it
    for (const f of used().filter(n => n.includes(OLD))) fs.utimesSync(path.join(l.place, f), new Date(0), new Date(0)); // it was given up days ago
    await l.start(NEW, {}, l.skill(NEW), at);
    assert.deepEqual([l.there(), used().filter(n => n.includes(OLD))], [[NEW], []]);
    const hub = l.hub("open", NEW), far = l.hub("far", NEW, {}, l.at("elsewhere/far")), said = await l.node([path.join(l.copy(NEW), "scripts/owncopy.cjs"), "--closed", hub]);
    assert.deepEqual([said.word, said.code, l.there()], ["refused", 2, [NEW]]);
    await l.node([path.join(l.copy(NEW), "scripts/owncopy.cjs"), "--named", far], {}, at);
    assert.match((await l.close(hub, NEW)).out, /^stays: /, "a hub outside the known workspaces is known by its name");
    assert.match((await l.close(far, NEW)).out, /^gone: /);
    assert.equal(fs.existsSync(l.at("copies")), false, "not even an empty folder stays");
  });

  test(`${name}: where no mark can be written or deleted, --named and --closed refuse in one line`, async t => {
    const l = lab(t, root), hub = l.hub("one", OLD), named = () => l.node([path.join(l.copy(OLD), "scripts/owncopy.cjs"), "--named", hub]);
    await l.start(), fs.chmodSync(l.place, 0o555);
    const first = await named();
    fs.chmodSync(l.place, 0o755), await named(), fs.chmodSync(l.place, 0o555);
    for (const r of [first, await l.close(hub)]) assert.match(`${r.code} ${r.out}`, /^2 refused: .*EACCES[^\n]*$/, r.err);
  });

  test(`${name}: a folder that is no such copy, a link, and what somebody put into a copy are left alone`, async t => {
    const l = lab(t, root), v = n => path.join(l.place, n);
    assert.equal((await l.start()).word, "copy"), l.install(NEW);
    l.put(path.join(v("0.0.1"), "hub/SKILL.md"), "no origin.json"), l.put(path.join(v("0.0.2"), "origin.json"), "{}"), l.put(v("notes.txt"), "x");
    l.put(l.at("mine/hub/x"), "x"), fs.copyFileSync(path.join(v(OLD), "origin.json"), l.at("mine/origin.json")), fs.symlinkSync(l.at("mine"), v("0.0.3"));
    fs.cpSync(v(OLD), v("0.0.4"), { recursive: true }), spawnSync("chmod", ["-R", "u+w", v("0.0.4")]), l.put(path.join(v("0.0.4"), "hub/references/mine.md"), "x");
    fs.cpSync(v(OLD), v("0.0.5"), { recursive: true }), spawnSync("chmod", ["-R", "u+w", v("0.0.5")]), fs.rmSync(path.join(v("0.0.5"), "hub/references"), { recursive: true }), fs.symlinkSync(l.at("mine"), path.join(v("0.0.5"), "hub/references"));
    fs.cpSync(v(OLD), v("0.0.6"), { recursive: true });
    fs.cpSync(v(OLD), l.at("apart"), { recursive: true }), fs.symlinkSync(l.at("apart"), v("0.0.7")), fs.cpSync(v(OLD), v("kept"), { recursive: true });
    const before = [held(l.at("mine")), held(l.at("apart")), fs.statSync(l.at("apart")).mode];
    await l.start(NEW);
    assert.deepEqual(l.there(), ["0.0.1", "0.0.2", "0.0.3", "0.0.4", "0.0.5", "0.0.7", OLD, NEW, "kept", "notes.txt"], "the one more copy that nobody names is gone");
    assert.deepEqual([held(l.at("mine")), held(l.at("apart")), fs.statSync(l.at("apart")).mode], before, "no link is followed");
  });

  test(`${name}: run again from the copy it names the same one, or the client's folder when that copy is damaged`, async t => {
    const l = lab(t, root), again = () => l.node([path.join(l.copy(OLD), "scripts/owncopy.cjs"), l.copy(OLD)]);
    await l.start(), l.install(NEW), fs.rmSync(path.join(l.cache, OLD), { recursive: true });
    assert.equal((await again()).out, `copy: ${l.copy(OLD)}`, "no change to another version in the middle of a start");
    l.unmark();
    assert.equal((await again()).out, `copy: ${l.copy(OLD)}`);
    assert.deepEqual(l.there(), [OLD], "the copy it names is held again, and not swept away");
    spawnSync("chmod", ["-R", "u+w", l.copy(OLD)]), fs.writeFileSync(path.join(l.copy(OLD), "SKILL.md"), "other");
    assert.match((await again()).out, new RegExp(`^client: ${l.skill(NEW)}: .*\nread: ${l.skill(NEW)}/SKILL\\.md`));
  });

  test(`${name}: statecheck knows the field: a full path or nothing, in words the text gives`, async t => {
    const l = lab(t, root, { small: false }), check = async state => (await l.node([path.join(l.skill(OLD), "scripts/statecheck.cjs"), l.hub("x", null, { v: 2, lanes: [], workers: [], decisions: [], log: [], ...state })])).out;
    for (const ok of [{}, { skill: "" }, { skill: l.copy(OLD) }]) assert.match(await check(ok), /^ok: [^\n]*$/, JSON.stringify(ok));
    for (const bad of [{ skill: "hub" }, { skill: true }]) assert.match(await check(bad), /^refused: .*\nproblem: skill: /, JSON.stringify(bad));
  });

  test(`${name}: the steps say it in one place, and every place that needs it leads there`, () => {
    const skill = doc(root, "SKILL.md").split("\n## Start or resume\n")[1], own = doc(root, "references/own-copy.md");
    assert.match(skill.trim(), /^\*\*Your folder\.\*\* "This skill's folder" is the one this text came from, until \[references\/own-copy\.md\]\(references\/own-copy\.md\) gives a new hub another: read it after step 1, before you ask or write anything.*If it is gone already, use the newest version folder beside it/);
    assert.match(own, /node <this skill's folder>\/scripts\/owncopy\.cjs "<the folder this text came from>"/);
    assert.match(own, /^\| `copy:` \| From now on "this skill's folder" and "<skill folder>" mean the folder after this word, in every file of this skill\./m);
    assert.match(own, /^\| `read:` \| .*whole.*before anything else/m);
    assert.match(own, /^\| `client:` \| .*one sentence/m);
    assert.match(own, /On the Claude app/), assert.match(own, /In Codex, run .* outside the sandbox/);
    assert.match(doc(root, "references/start.md"), /^ {3}\*\*The copy you run from\.\*\* .*`skill`.*owncopy\.cjs --named <hub>.*`refused:`, .* once more.* take `skill` out again/m);
    assert.match(doc(root, "references/cleanup.md").trim().split("\n").at(-1), /^\*\*The copy of this skill, last of all\.\*\* .*owncopy\.cjs --closed <hub>.*`refused:`, run it once more/);
    assert.match(doc(root, "templates/state.js"), /^ {2}\/\/ skill: /m);
  });
}

test("Stable has none of it before a promotion", () => {
  const has = [fs.existsSync(path.join(ROOT, "skills/hub/scripts/owncopy.cjs")), ...["SKILL.md", "references/start.md", "references/cleanup.md"].map(f => /own-?copy/.test(doc("", f)))];
  assert.deepEqual(has, has.map(() => stableHas(FEATURE)));
});

whileExperiment(FEATURE, "the patch applies to Stable alone, changes these files and no other, and the preview's guide says what it is", () => {
  const r = spawnSync(process.execPath, [path.join(ROOT, "tools/package-canary.cjs"), "--promotion", FEATURE], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual([...r.stdout.matchAll(/^diff --git a\/skills\/hub\/(\S+)/gm)].map(m => m[1]), ["SKILL.md", "references/cleanup.md", "references/own-copy.md", "references/start.md", "scripts/doctor.cjs", "scripts/latest.cjs", "scripts/owncopy.cjs", "scripts/statecheck.cjs", "templates/state.js"]);
  const skill = r.stdout.split("\ndiff --git ")[0].split("\n@@").slice(1).join("\n").split("\n"), bytes = sign => skill.filter(l => l[0] === sign).reduce((n, l) => n + Buffer.byteLength(l), 0);
  assert.ok(bytes("+") <= bytes("-"), `SKILL.md pays for its pointer: ${bytes("+")} for ${bytes("-")}`);
  assert.match(fs.readFileSync(path.join(ROOT, "canary/README.md"), "utf8"), /^`own-copy` .*It helps when /m);
});
