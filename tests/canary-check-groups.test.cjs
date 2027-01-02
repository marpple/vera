"use strict";
// check-groups: the parts of one full check that share nothing run at the same time, under one turn of check-turns. Each is a line of its own, and
// checkturn.cjs knows them by their worktree and their start within a minute: up to three at once, a second and third only with memory for them.
// Each line runs as an agent's tool runs it: `sh -c` in a process group of its own, over a cache folder and a `vm_stat` of the test.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const vm = require("node:vm");
const { execFileSync, spawn } = require("node:child_process");
const { copies, stableHas, whileExperiment } = require("./channel.cjs");
const { until, atEnd, sleep } = require("./helpers.cjs");

const ROOT = path.join(__dirname, ".."), FEATURE = "check-groups";
const text = (root, file) => fs.readFileSync(path.join(ROOT, root, "skills/hub", file), "utf8");
const rule5 = root => (text(root, "references/worker-spec.md").match(/^5\. VERIFICATION IS REQUIRED\..*(?:\n   .*)*/m) || [""])[0];
// A check that ends when the test opens it, or after five minutes where a signal ended the test.
const gate = name => `echo "begin ${name}" >> "$LOG"; n=0; while [ ! -e "$LOG.${name}" ] && [ $((n += 1)) -lt 6000 ]; do sleep 0.05; done; echo "end ${name}" >> "$LOG"`;
const ago = s => new Date(Date.now() - s * 1000).toISOString();

// line(name, folder): one line of the protocol with that check. session(names): those lines in folder a, by one session that the test can kill: done is when the last of them has ended. free(gb): the memory vm_stat shows from now on.
function lab(t, root, { gb = 64, env = {} } = {}) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "vera-groups-"))), log = path.join(dir, "log"), bin = path.join(dir, "bin"), places = path.join(dir, "cache", "vera-check-turns"), lines = [];
  atEnd(t, () => fs.rmSync(dir, { recursive: true, force: true }));
  atEnd(t, () => { for (const p of lines) try { process.kill(-p.pid, "SIGKILL"); } catch {} });
  fs.mkdirSync(bin), fs.mkdirSync(places, { recursive: true });
  const free = n => (fs.writeFileSync(path.join(dir, "vm.next"), `Mach Virtual Memory Statistics: (page size of 16384 bytes)\nPages free: ${Math.round(n * 65536)}.\nPages purgeable: 0.\nFile-backed pages: 0.\n`), fs.renameSync(path.join(dir, "vm.next"), path.join(dir, "vm")));
  free(gb), fs.writeFileSync(path.join(bin, "vm_stat"), `#!/bin/sh\ncat "${path.join(dir, "vm")}"\n`, { mode: 0o755 });
  const turn = `node "${path.join(ROOT, root, "skills/hub/scripts/checkturn.cjs")}"; `, session = (...names) => line(names, "a", "", true);
  const line = (name, folder = "a", check = gate(name), other = false) => {
    fs.mkdirSync(path.join(dir, folder), { recursive: true });
    const text = Array.isArray(name) ? name.map(n => turn + gate(n)) : [turn + check];
    // `other`: a line of another session, as a reviewer's: this test is the process above the shell of every other one.
    const p = spawn(other ? process.execPath : "/bin/sh", other ? ["-e", `let left = process.argv.length - 1; for (const l of process.argv.slice(1)) require("node:child_process").spawn("/bin/sh", ["-c", l], { stdio: "inherit" }).on("close", c => --left || process.exit(c))`, ...text] : ["-c", ...text], { cwd: path.join(dir, folder), detached: true, stdio: ["ignore", "ignore", "pipe"],
      env: { ...process.env, PATH: bin + path.delimiter + process.env.PATH, VERA_CACHE_DIR: path.join(dir, "cache"), VERA_CHECK_TURN_MINUTES: "5", VERA_CHECK_TURN_LOOK_MS: "200", LOG: log, ...env } });
    let err = ""; p.stderr.on("data", d => err += d), lines.push(p), p.err = () => err;
    p.done = new Promise(r => p.on("close", code => r(code)));
    return p;
  };
  // From now on `node` is a launcher, as Volta's: it starts the real one as a child, and ends with it.
  const launcher = () => fs.writeFileSync(path.join(bin, "node"), `#!${process.execPath}\nrequire("node:child_process").spawn(process.execPath, process.argv.slice(2), { stdio: "inherit" }).on("close", c => process.exit(c));\n`, { mode: 0o755 });
  // From now on ps gives the first question for all processes no answer; the file "told" is there once it was asked again.
  const late = () => { fs.writeFileSync(path.join(dir, "first"), ""), fs.writeFileSync(path.join(bin, "ps"), `#!/bin/sh\ncase "$1" in -A) rm "${dir}/first" 2> /dev/null && exit 2; echo x > "${dir}/told";; esac\nexec /bin/ps "$@"\n`, { mode: 0o755 }); };
  const turns = () => { try { const n = Math.max(...fs.readdirSync(places).map(f => +(f.match(/^turns\.(\d+)\.json$/) || [])[1]).filter(Boolean)); return JSON.parse(fs.readFileSync(path.join(places, `turns.${n}.json`), "utf8")); } catch { return []; } };
  const read = () => (fs.existsSync(log) ? fs.readFileSync(log, "utf8").trim().split("\n") : []);
  return { dir, line, session, free, launcher, late, read, turns, put: list => fs.writeFileSync(path.join(places, "turns.1.json"), JSON.stringify(list)),
    runs: (...names) => until(`${names.join(", ")} at work`, () => names.every(n => read().includes(`begin ${n}`))), waits: (p, words) => until(`it says "${words}"`, () => p.err().includes(words)),
    open: (...names) => names.forEach(n => fs.writeFileSync(`${log}.${n}`, "")) };
}
// On a machine with fewer than four cores one group runs at a time, and nothing below can be seen.
const few = Math.floor(os.cpus().length / 2) < 2 && "fewer than four cores", three = few || (Math.floor(os.cpus().length / 2) < 3 && "fewer than six cores");

for (const { name, root } of copies(FEATURE)) {
  test(`${name}: the groups of one full check run at the same time, and the check of another worktree waits for all of them`, { skip: few }, async t => {
    const { dir, line, read, runs, waits, open } = lab(t, root), a = line("a"), b = line("b");
    await runs("a", "b");
    const other = line("other", "b");
    await waits(other, "turn: waiting for the full check in " + path.join(dir, "a"));
    assert.match(other.err(), /, 0 before this one$/m, "the two groups are one check before it");
    open("a"), await a.done, await sleep(1000);
    assert.ok(!read().includes("begin other"), "one group is still at work");
    open("b"), await runs("other"), open("other");
    assert.deepEqual(await Promise.all([b.done, other.done]), [0, 0]);
  });

  test(`${name}: a group that starts after another check began to wait still goes with its own`, { skip: few }, async t => {
    const { line, read, runs, waits, open } = lab(t, root), a = line("a");
    await runs("a");
    const other = line("other", "b");
    await waits(other, "turn: waiting");
    const b = line("b");
    await runs("b");
    assert.ok(!read().includes("begin other"));
    open("a", "b", "other"), await Promise.all([a, b, other].map(p => p.done));
  });

  test(`${name}: a fourth group waits for one of the three, and says for what`, { skip: three }, async t => {
    const { line, read, runs, waits, open } = lab(t, root), all = ["a", "b", "c"].map(n => line(n));
    await runs("a", "b", "c");
    const d = line("d");
    await waits(d, "turn: waiting for a group of the same full check");
    await sleep(600), assert.ok(!read().includes("begin d"));
    open("b"), await runs("d"), open("a", "c", "d"), await Promise.all([...all, d].map(p => p.done));
  });

  test(`${name}: a second group starts only with memory for it, and a third only with memory for two`, { skip: few }, async t => {
    const { line, free, read, runs, waits, open } = lab(t, root, { gb: 3.5 }), a = line("a");
    await runs("a");
    const b = line("b");
    await waits(b, "turn: waiting for a group of the same full check");
    await sleep(600), assert.ok(!read().includes("begin b"));
    free(4.5), await runs("b");
    const c = line("c");
    await waits(c, "turn: waiting for a group of the same full check");
    await sleep(600), assert.ok(!read().includes("begin c"), "4.5 GB are enough for one beside the first, not for two");
    if (!three) free(5.5), await runs("c"), open("a", "b");
    else open("a", "b"), await runs("c");
    open("c"), await Promise.all([a, b, c].map(p => p.done));
  });

  test(`${name}: a second run of the check in the same worktree, a minute or more after the first, still waits for its turn`, async t => {
    const { dir, line, read, waits, put } = lab(t, root);
    // An entry of this test's process stands for a check that began 61 seconds ago, in the form of an older script, which wrote no \`set\`.
    put([{ pid: process.pid, born: "", group: false, cwd: path.join(dir, "a"), since: ago(61), at: ago(61) }]);
    const late = line("late");
    await waits(late, "turn: waiting for the full check in " + path.join(dir, "a"));
    await sleep(600), assert.deepEqual(read(), []);
  });

  test(`${name}: a line that runs again after it was cut off waits for what the first one left behind`, async t => {
    const { dir, line, read, waits, turns } = lab(t, root), cut = line("cut", "a", `sleep 300 >/dev/null 2>&1 & echo "begin cut" >> "$LOG"; wait`);
    await until("the check runs and its place is taken", () => read().length === 1 && turns().some(e => e.at));
    process.kill(cut.pid, "SIGKILL"), await cut.done;
    const again = line("again");
    await waits(again, "turn: waiting for the full check in " + path.join(dir, "a"));
    await sleep(600), assert.deepEqual(read(), ["begin cut"]);
  });

  for (const which of ["first", "second"]) test(`${name}: it waits for that also while another group of the check still runs, the ${which} one cut off`, { skip: few }, async t => {
    const { dir, line, read, runs, waits, turns } = lab(t, root), left = `sleep 300 >/dev/null 2>&1 & echo "begin cut" >> "$LOG"; wait`;
    const one = line(which === "first" ? "cut" : "beside", "a", which === "first" ? left : undefined);
    await until("the first has its place", () => turns().some(e => e.at));
    const two = line(which === "first" ? "beside" : "cut", "a", which === "first" ? undefined : left), cut = which === "first" ? one : two;
    await runs("cut", "beside"), await until("both have their place", () => turns().filter(e => e.at).length === 2);
    process.kill(cut.pid, "SIGKILL"), await cut.done;
    const again = line("again");
    await waits(again, "turn: waiting for the full check in " + path.join(dir, "a"));
    await sleep(600), assert.ok(!read().includes("begin again"), "what the cut line left behind would meet it");
  });

  test(`${name}: behind a launcher of node the line's shell holds the place, and the groups still know each other`, { skip: few }, async t => {
    const { dir, line, launcher, read, runs, waits, turns, open } = lab(t, root);
    launcher();
    const a = line("a");
    await runs("a");
    assert.deepEqual(turns().map(e => [e.pid, e.by, e.group]), [[a.pid, process.pid, true]], "not the launcher, which has ended");
    const b = line("b");
    await runs("b"), assert.ok(!read().includes("end a"), "a group of the same check runs beside it");
    const other = line("other", "b");
    await waits(other, "turn: waiting for the full check in " + path.join(dir, "a"));
    await sleep(600), assert.ok(!read().includes("begin other"));
    open("a", "b", "other"), assert.deepEqual(await Promise.all([a, b, other].map(p => p.done)), [0, 0, 0]);
  });

  test(`${name}: two lines that wait for one turn both end with their session and give their places in the line back`, async t => {
    const { dir, line, session, read, runs, waits, turns, open } = lab(t, root), other = line("other", "b");
    await runs("other");
    const two = session("a", "b");
    await until("both to stand in the line as one check", () => turns().length === 3 && turns().filter(e => e.by === two.pid).length === 2 && turns().filter(e => e.set).length === 1);
    two.kill("SIGKILL"), await until("both to say that their session is gone", () => two.err().match(/^turn: ended: the session that started this is gone/gm)?.length === 2);
    await two.done, assert.deepEqual(turns().map(e => e.cwd), [path.join(dir, "b")]);
    const next = line("next", "c");
    await waits(next, "turn: waiting for the full check in " + path.join(dir, "b"));
    open("other", "next"), await next.done;
    assert.deepEqual(read(), ["begin other", "end other", "begin next", "end next"], "neither of the two checks began");
  });

  test(`${name}: a turn that a second line joined is kept for the first, whose check runs, when their session is gone`, async t => {
    const { dir, line, session, read, runs, waits, turns, open } = lab(t, root, { gb: 3.5 }), two = session("a", "b");
    await waits(two, "turn: waiting for a group of the same full check");
    await until("one of the two to run its check", () => read().length);
    const [mine] = read().map(l => l.slice(-1)), other = line("other", "c");
    await waits(other, "turn: waiting for the full check in " + path.join(dir, "a"));
    two.kill("SIGKILL"), await waits(two, "turn: ended: the session that started this is gone");
    assert.equal(turns().length, 2, "the place of the line that waited is given back");
    await sleep(1000), assert.deepEqual([read(), turns()[0].cwd], [["begin " + mine], path.join(dir, "a")], "the turn is not given back while that check runs");
    open(mine), await two.done, await runs("other"), open("other"), await other.done;
    assert.deepEqual(read(), ["begin " + mine, "end " + mine, "begin other", "end other"]);
  });

  test(`${name}: behind a launcher of node the line's shell holds the place also when ps told it only while the line waited, and the next group shares it`, { skip: few }, async t => {
    const { dir, line, launcher, late, runs, waits, turns, open } = lab(t, root), other = line("other", "b");
    await runs("other");
    launcher(), late();
    const a = line("a");
    await waits(a, "turn: waiting"), await until("the line to ask again", () => fs.existsSync(path.join(dir, "told"))), await sleep(1000);
    assert.deepEqual(turns().map(e => [e.cwd, e.by]), ["b", "a"].map(d => [path.join(dir, d), process.pid]), "the entry that waits names the session");
    open("other"), await runs("a");
    assert.deepEqual(turns().map(e => [e.pid, e.by]), [[a.pid, process.pid]], "not the launcher, which has ended");
    const b = line("b");
    await runs("b"), assert.equal(turns().length, 2, "a group of the same check runs beside it");
    open("a", "b"), assert.deepEqual(await Promise.all([a.done, b.done]), [0, 0]);
  });

  test(`${name}: a group whose session ps told only while it waited goes to its own check, before one that came between`, { skip: few }, async t => {
    const { dir, line, launcher, late, runs, waits, turns, open } = lab(t, root), other = line("other", "b"), at = (...names) => names.map(n => path.join(dir, n));
    await runs("other");
    const a = line("a");
    await waits(a, "turn: waiting");
    const between = line("between", "c");
    await waits(between, "turn: waiting");
    launcher(), late();
    const b = line("b");
    await until("the group to stand behind the first", () => turns()[2]?.cwd === at("a")[0]);
    assert.deepEqual([turns().map(e => e.cwd), turns()[2].set], [at("b", "a", "a", "c"), turns()[1].since]);
    open("other"), await runs("a", "b"), open("a", "b", "between"), await Promise.all([other, a, b, between].map(p => p.done));
  });

  test(`${name}: a full check that another session starts in the same worktree still waits for its turn`, async t => {
    const { dir, line, read, runs, waits, open } = lab(t, root), worker = line("worker");
    await runs("worker");
    const reviewer = line("reviewer", "a", gate("reviewer"), true);
    await waits(reviewer, "turn: waiting for the full check in " + path.join(dir, "a"));
    await sleep(600), assert.ok(!read().includes("begin reviewer"));
    open("worker"), await worker.done, await runs("reviewer");
    const again = line("again"); // the worker's second run, within a minute of the reviewer's first
    await waits(again, "turn: waiting for the full check in " + path.join(dir, "a"));
    await sleep(600), assert.ok(!read().includes("begin again"));
    open("reviewer", "again"), await Promise.all([reviewer.done, again.done]);
  });

  test(`${name}: each group has its own exit code, and one that fails ends no other`, { skip: few }, async t => {
    const { line, runs, open } = lab(t, root), a = line("a"), bad = line("bad", "a", "exit 3");
    await runs("a");
    assert.equal(await bad.done, 3);
    open("a"), assert.equal(await a.done, 0);
  });

  test(`${name}: of six groups that start at the same moment no more than three ever run at once`, { skip: three }, async t => {
    const { line, read } = lab(t, root), names = [..."abcdef"];
    const all = names.map(n => line(n, "a", `echo "begin ${n}" >> "$LOG"; sleep 0.4; echo "end ${n}" >> "$LOG"`));
    await Promise.all(all.map(p => p.done));
    let now = 0, most = 0;
    for (const l of read()) now += l.startsWith("begin") ? 1 : -1, most = Math.max(most, now);
    assert.equal(read().length, 12), assert.ok(most <= 3, `${most} at once`);
  });

  test(`${name}: the dashboard counts the groups of one check as one, and names no item as waiting whose check is at work`, t => {
    const { dir } = lab(t, root), hub = path.join(dir, "hub"), places = path.join(dir, "cache", "vera-check-turns");
    for (const d of ["hub", "w/n1", "w/n2", "elsewhere"]) fs.mkdirSync(path.join(dir, d), { recursive: true });
    fs.copyFileSync(path.join(ROOT, root, "skills/hub/templates/sync.cjs"), path.join(hub, "sync.cjs"));
    fs.writeFileSync(path.join(dir, "bin", "orca"), "#!/bin/sh\necho '{}'\n", { mode: 0o755 });
    fs.writeFileSync(path.join(hub, "state.js"), `window.HUB_STATE = ${JSON.stringify({ v: 2, runtime: "orca", runId: "run_1", lanes: [{ items: ["N1", "N2"].map(id => ({ id, status: "active" })) }], workers: ["N1", "N2"].map(item => ({ item, tone: "active", path: path.join(dir, "w", item.toLowerCase()) })) })};`);
    const shown = list => {
      fs.writeFileSync(path.join(places, "turns.1.json"), JSON.stringify(list.map(([folder, s, o]) => ({ pid: process.pid, born: "", group: false, cwd: path.join(dir, folder), since: ago(s), at: null, ...o }))));
      execFileSync(process.execPath, [path.join(hub, "sync.cjs"), "--once"], { env: { ...process.env, PATH: path.join(dir, "bin") + path.delimiter + process.env.PATH, VERA_CACHE_DIR: path.join(dir, "cache"), VERA_TRANSCRIPTS: dir, HUB_TOP: dir }, timeout: 30000 });
      const ctx = { window: {} };
      vm.runInNewContext(fs.readFileSync(path.join(hub, "live.js"), "utf8"), ctx);
      return Object.fromEntries(Object.entries(ctx.window.HUB_LIVE.turns || {}).map(([item, { ahead }]) => [item, ahead]));
    };
    const set = ago(50), at = ago(40);
    assert.deepEqual(shown([["elsewhere", 50, { set, at }], ["elsewhere", 49, { set, at }], ["elsewhere", 48, { set }], ["w/n1", 20]]), { N1: 1 }, "three groups of one check stand before N1 once");
    assert.deepEqual(shown([["w/n1", 50, { set, at }], ["w/n1", 49, { set }], ["w/n2", 20]]), { N2: 1 }, "N1 is at its check");
    assert.deepEqual(shown([["w/n1", 50, { at }], ["w/n1", 20]]), {}, "the worker's check is at work, its reviewer's waits");
  });

  test(`${name}: the hub names groups only where it read that they share nothing, and a worker makes none of its own`, () => {
    const spec = text(root, "references/worker-spec.md"), how = spec.split("\n## Groups of the full check\n")[1].split("\n## ")[0], groups = (rule5(root).match(/^ {3}GROUPS\. .*/m) || [""])[0];
    for (const what of ["a database or its schema", "a port", "an emulator or a device", "a folder one of them writes", "a container or another service"]) assert.ok(how.includes(what), what);
    assert.match(how, /A difference you only suppose does not count: when you cannot tell, they are one group\. Inside a group the quickest stands first\./);
    assert.match(groups, /Start them together, each as a line of its own in the background, `<turn line>; <the group's command>`, all within one minute/);
    assert.match(groups, /Wait for the end of every group, also when one failed: the full check has passed when each of them has\. `verify\.command` and the summary name every group\.[^\n]*With groups or without, your `verified` says how long the full check took, and each group\.$/);
    assert.match(groups, /So never start two lines for commands that are not two groups\./);
    assert.match(groups, /Make no groups of your own, and where your tool runs nothing in the background, run them in one line, one after the other\./);
    assert.ok(rule5(root).indexOf("TURNS.") < rule5(root).indexOf("GROUPS."), "a hub with no turn line leaves the groups out with the turns");
    assert.match(text(root, "references/splitting.md"), /^- \*\*How long their checks take\.\*\* [^\n]*start first the one whose full check is shorter/m);
  });
}

test("Stable has none of it until the feature is promoted", () => {
  assert.equal(/GROUPS\./.test(text("", "references/worker-spec.md")), stableHas(FEATURE));
  assert.equal(/How long their checks take/.test(text("", "references/splitting.md")), stableHas(FEATURE));
});

whileExperiment(FEATURE, "the memory is read as ceiling.cjs reads it", () => {
  const body = f => text("canary/", f).match(/^function available\(\) \{\n[\s\S]*?\n\}/m)[0], share = f => text("canary/", f).match(/^const GB = .*$/m)[0];
  assert.equal(body("scripts/checkturn.cjs"), body("scripts/ceiling.cjs"));
  assert.equal(share("scripts/checkturn.cjs"), share("scripts/ceiling.cjs"));
});

whileExperiment(FEATURE, "the experiment's patch changes those files alone, and the preview's guide says what it does", () => {
  const files = [...fs.readFileSync(path.join(ROOT, "tools/canary/check-groups.patch"), "utf8").matchAll(/^diff --git a\/skills\/hub\/(\S+)/gm)].map(m => m[1]).sort();
  assert.deepEqual(files, ["references/reviewer.md", "references/splitting.md", "references/worker-spec.md", "scripts/checkturn.cjs", "templates/sync.cjs"]);
  assert.match(fs.readFileSync(path.join(ROOT, "canary/README.md"), "utf8"), /^`check-groups` runs the parts of one full check that share nothing at the same time\./m);
});
