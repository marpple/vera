"use strict";
// Keeps true: a wait ends with the session that started it (#1028). Each of the five runs here as an agent's tool runs it, under two shells of a process of its
// own, which stands for the session and is ended by SIGKILL: the shells live on, and the wait has to end. Beside it the same wait runs for an owner that lives.
// `ps` is a script first on PATH that logs each call and can say what the real one does not. What a wait says and its exit code go to files, which outlive the owner.
require("./git-env.cjs");
const test = require("node:test"), { describe } = test;
const assert = require("node:assert/strict");
const fs = require("node:fs"), os = require("node:os"), path = require("node:path");
const { spawn, spawnSync } = require("node:child_process"), { createHash } = require("node:crypto");
const { until, atEnd, launcher } = require("./helpers.cjs");
const { endOwn, held } = require("./own.cjs");
const { copies } = require("./channel.cjs");
const start = require("./start.cjs");

const ROOT = path.join(__dirname, ".."), BOTH = [{ name: "Stable", root: "" }, { name: "Canary", root: "canary/" }];
const LONGEST = 4000, ENDED = /^(turn: )?ended: the session that started this is gone/m, UNTOLD = /^ended: after [\d.]+ hours, since nothing tells which session started this; start it again$/m;
// -f: no file of this user's shell puts another folder before the PATH given here.
const SESSION = `require("node:child_process").spawn("/bin/zsh", ["-f", "-c", '/bin/sh "$0/line"; echo $? > "$0/code"', process.argv[1]], { stdio: "ignore" }); setTimeout(() => {}, 300000);`;
// The same with one shell, as Codex has it, and zsh replaces itself by the last command of its line: what the line starts alone is a child of the session.
const ONE = `const fs = require("node:fs"), dir = process.argv[1], out = fs.openSync(dir + "/said", "a"); fs.writeFileSync(dir + "/session", String(process.pid)); require("node:child_process").spawn("/bin/zsh", ["-f", "-c", fs.readFileSync(dir + "/line", "utf8")], { stdio: ["ignore", out, out] }); setTimeout(() => {}, 300000);`;
const script = (root, name) => path.join(ROOT, root, "skills/hub/scripts", name);
const sync = (runtime, ...args) => (t, root, dir) => {
  fs.writeFileSync(path.join(dir, "state.js"), `window.HUB_STATE = ${JSON.stringify({ v: 2, runtime, lanes: [] })};\n`);
  fs.copyFileSync(path.join(ROOT, root, "skills/hub/templates/sync.cjs"), path.join(dir, "sync.cjs"));
  return [path.join(dir, "sync.cjs"), ...args];
};
// The line of a hub that runs from a copy of its own: it names a file beside the copies, which runs a script of a copy only where origin.json has its sum. This copy holds no other.
const copied = (t, root, dir) => {
  const place = path.join(dir, "skills"), hub = path.join(place, "0.1.0/hub"), files = {};
  fs.mkdirSync(path.join(hub, "scripts"), { recursive: true });
  for (const f of ["scripts/checkturn.cjs", "scripts/statefile.cjs"]) fs.copyFileSync(path.join(ROOT, root, "skills/hub", f), path.join(hub, f)), files[f] = createHash("sha256").update(fs.readFileSync(path.join(hub, f))).digest("hex");
  fs.writeFileSync(path.join(place, "0.1.0/origin.json"), JSON.stringify({ files })), fs.copyFileSync(script(root, "turnline.cjs"), path.join(place, "checkturn.cjs"));
  fs.writeFileSync(path.join(dir, "state.js"), `window.HUB_STATE = ${JSON.stringify({ skill: hub })};\n`);
  return [path.join(place, "checkturn.cjs"), dir];
};
const PENDING = { headRefOid: "a".repeat(40), mergeStateStatus: "BLOCKED", statusCheckRollup: [{ __typename: "CheckRun", name: "test", status: "IN_PROGRESS", conclusion: "" }] };

// of: the copies that have it. args: what makes it wait in this folder, as the arguments of node. longest: the variable that holds its longest time here, and what it
// says and exits with after that. A wait of start-page ends with the server of its folder, which has a longest time, and a turn that waits that long is taken.
const WAITS = {
  "sync.cjs --wait": { of: BOTH, args: sync("claude-app", "--wait"), longest: { VERA_SILENT_MS: LONGEST }, after: [4, UNTOLD] },
  "sync.cjs --feedback --follow": { of: BOTH, args: sync("orca", "--feedback", "--follow"), longest: { VERA_SILENT_MS: LONGEST }, after: [4, UNTOLD] },
  "checkswait.cjs": { of: BOTH, args: (t, root, dir) => { fs.writeFileSync(path.join(dir, "bin/gh"), `#!/bin/sh\necho '${JSON.stringify(PENDING)}'\n`, { mode: 0o755 }); return [script(root, "checkswait.cjs"), dir, "41"]; }, longest: { VERA_CHECKSWAIT_TIMEOUT_MS: LONGEST }, after: [3, /^waiting: after/m] },
  "startserve.cjs --feedback --follow": { of: copies("start-page"), args: (t, root, dir, env) => [script(root, "startserve.cjs"), start.hub(t, root, { env }).at(), "--feedback", "--follow"], longest: { VERA_START_NOBODY_MS: LONGEST }, after: [3, /^ended: no server of this folder runs/m] },
  "checkturn.cjs": { of: copies("check-turns"), args: (t, root) => [script(root, "checkturn.cjs")], turn: true, longest: { VERA_CHECK_TURN_MINUTES: LONGEST / 60000 }, after: [0, /^turn: (taken after|waited)/m] },
  "the line beside the copies": { of: copies("own-copy"), args: copied, turn: true, longest: { VERA_CHECK_TURN_MINUTES: LONGEST / 60000 }, after: [0, /^turn: (taken after|waited)/m] },
};

// A folder for one wait, which wait(name) starts under a session of its own. A check that holds the only turn goes before a turn, until free().
// how: "none" where its `ps` answers nothing, "first" and "late" where it gives the first question alone no answer and "late" holds the second until kill() saw the session exit, "launcher" where `node` is
// one and has a shell above it, "direct" where it has none, and "bare" where the session is a plain `node` under a shell and starts the wait with no launcher and no shell between, and as "between" with a `ps` that takes two seconds
// for its second question, in which the test gets the session. other(): from then on it gives the session another start time.
async function lab(t, { args, turn }, root, env = {}, how = "") {
  const top = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "waits-end-"))), groups = [], at = (...p) => path.join(top, ...p), waiting = [];
  atEnd(t, () => fs.rmSync(top, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  atEnd(t, async () => { await until("what was started to exit", () => !endOwn(groups).length); });
  const all = { ...process.env, VERA_CACHE_DIR: at("cache"), VERA_CHECK_TURN_LOOK_MS: "100", VERA_WAIT_MS: "200", VERA_START_NOBODY_MS: "60000", ...env };
  const session = async (name, line) => {
    const dir = at(name), bin = path.join(dir, "bin"), file = f => path.join(dir, f), read = f => { try { return fs.readFileSync(file(f), "utf8"); } catch { return ""; } };
    fs.mkdirSync(bin, { recursive: true });
    fs.writeFileSync(path.join(bin, "ps"), `#!/bin/sh\necho "$@" >> "${dir}/asked"\n[ -e "${dir}/none" ] && exit 2\nrm "${dir}/first" 2> /dev/null && exit 2\nn=0; while [ -e "${dir}/hold" ] && [ $n -lt 300 ]; do n=$((n+1)); sleep 0.05; done\ncase "$*" in *args=*) [ -e "${dir}/between" ] && touch "${dir}/now" && sleep 2;; esac\n/bin/ps "$@" | sed "/^ *$(cat "${dir}/other" 2> /dev/null || echo none) /s/ 20[0-9][0-9]/ 1999/"\necho "$@" >> "${dir}/answered"\n`, { mode: 0o755 });
    const plain = how === "bare" || how === "between", one = plain || how === "direct", late = how === "first" || how === "late";
    if (how === "launcher" || how === "direct") launcher(bin, how === "direct" && dir); // one writes the exit code: the outer shell, or the launcher where there is none
    else if (late && !line || how === "none" || how === "between") fs.writeFileSync(file(late ? "first" : how), ""), how === "late" && fs.writeFileSync(file("hold"), "");
    fs.writeFileSync(file("line"), line || `node ${args(t, root, dir, all).map(a => `"${a}"`).join(" ")}${one ? "" : ` > "${dir}/said" 2>&1`}${turn ? `; touch "${dir}/ran"` : ""}\n`);
    const began = Date.now(), p = spawn(...(plain ? ["/bin/sh", ["-c", '"$0" -e "$1" "$2"; :', process.execPath, ONE, dir]] : [process.execPath, ["-e", one && !line ? ONE : SESSION, dir]]), { detached: true, stdio: "ignore", env: { ...all, PATH: [bin, all.PATH].join(path.delimiter) } });
    groups.push(held(p));
    const looks = f => read(f).split("\n").filter(l => l.includes("stat=")).length, s = { said: () => read("said"), over: () => read("code").trim() || (plain && ENDED.test(read("said")) ? "-" : ""), above: () => [read("above"), String(p.pid)], ran: () => fs.existsSync(file("ran")), asked: () => looks("asked"), answered: () => looks("answered"), other: () => fs.writeFileSync(file("other"), String(p.pid)),
      kill: async () => { if (plain) assert.equal(endOwn([{ pid: Number(read("session")), at: Date.now(), words: dir }]).length, 1); else p.kill("SIGKILL"); await until("the session to exit", () => p.signalCode || p.exitCode !== null); fs.rmSync(file("hold"), { force: true }); },
      ended: async () => { const code = await until("the wait to end", s.over, 60000).catch(e => assert.fail(`${e.message}; it said "${s.said()}"`)); return { code: Number(code), took: Date.now() - began }; } };
    // Until ps has answered what tells its session, which is not yet that it read the answer: on a busy computer ps may give it none within its 20 seconds, and it asks again after 5, 15 and 30 seconds
    // and then once a minute. Below a node that is the question for the commands too. For "none" and "late" it is enough that it asked. A wait that got no answer at all goes on below, where it has to end.
    const told = () => !(how === "launcher" || how === "direct" || how === "bare" && !turn) || read("answered").includes("args=");
    await until("it to know its session", () => (how === "none" || how === "late" ? s.asked() : how === "between" ? fs.existsSync(file("now")) : s.answered() && told()) || s.over(), how === "none" || how === "late" ? 10000 : 120000).catch(() => {});
    assert.ok(!s.answered() || told() || s.over(), `${name}: ps answered which processes there are, but in 120 s not the question for their commands, so it cannot know its session`);
    s.missed = s.asked() - 1;
    return s;
  };
  const turns = () => { try { const dir = at("cache/vera-check-turns"), n = Math.max(...fs.readdirSync(dir).map(f => Number((f.match(/^turns\.(\d+)\.json$/) || [])[1]) || 0)); return JSON.parse(fs.readFileSync(path.join(dir, `turns.${n}.json`), "utf8")); } catch { return []; } };
  if (turn) { await session("holder", `node "${script(root, "checkturn.cjs")}"; n=0; until [ -e "${top}/free" ] || [ ! $n -lt 1200 ]; do n=$((n+1)); sleep 0.05; done\n`); await until("the turn to be taken", () => turns().some(e => e.at)); }
  const wait = async name => { const s = await session(name); waiting.push(s); if (turn) await until("it to stand in the line", () => turns().length > waiting.length || s.over()); return s; };
  return { wait, turns, free: () => fs.writeFileSync(at("free"), "") };
}

// Each of these has a folder, a `ps`, a cache and sessions of its own and changes nothing of this process, so up to four run at the same time: most of their time is waiting. What
// stands below the group replaces the clock, the PATH or the files of this process, and runs alone.
describe("with a session of its own", { concurrency: Math.min(4, os.availableParallelism()) }, () => {
for (const [what, wait] of Object.entries(WAITS)) for (const { name, root } of wait.of) {
  test(`${name}: ${what} ends once its session was killed while the shell lives, and goes on for one that lives`, { timeout: 360000 }, async t => {
    const h = await lab(t, wait, root), mine = await h.wait("mine"), other = await h.wait("other");
    await mine.kill();
    const { code } = await mine.ended();
    assert.match(mine.said(), ENDED);
    assert.equal(code, wait.turn ? 143 : 4, "the outer shell lives on and tells how the line ended");
    assert.deepEqual([other.over(), other.said().match(ENDED)], ["", null], "the same wait goes on for a session that lives");
    assert.equal(other.asked() - other.missed, 1, "ps is asked for the session once at the start, and then once a minute");
    if (!wait.turn) return;
    assert.equal(h.turns().length, 2, "its place in the line is given back");
    h.free();
    await until("the next in line to run its check", other.ran);
    assert.equal(mine.ran(), false, "the check of the session that is gone never began");
  });

  test(`${name}: ${what} takes another program that got the id of its session for none`, { timeout: 360000 }, async t => {
    const h = await lab(t, wait, root, { VERA_OWNER_MS: "100" }), mine = await h.wait("mine");
    await until("the session to be asked for again and again", () => mine.answered() > 2 || mine.over());
    assert.equal(mine.over(), "", "it is the same process each time");
    mine.other();
    await mine.ended();
    assert.deepEqual([!!mine.said().match(ENDED), mine.ran()], [true, false], mine.said());
  });

  test(`${name}: ${what} asks again for its session when ps gave no answer at the start, and ends with it`, { timeout: 360000 }, async t => {
    const from = Date.now(), h = await lab(t, wait, root, {}, "first"), mine = await h.wait("mine");
    assert.deepEqual([mine.answered() > 0, mine.over(), Date.now() - from < 55000], [true, "", true], "it asked again within the first minute, and goes on");
    await mine.kill();
    const { code } = await mine.ended();
    assert.match(mine.said(), ENDED);
    assert.deepEqual([code, mine.ran()], [wait.turn ? 143 : 4, false]);
  });

  test(`${name}: ${what} ends with its session where node is a launcher that starts the real one`, { timeout: 360000 }, async t => {
    const h = await lab(t, wait, root, {}, "launcher"), mine = await h.wait("mine");
    await mine.kill();
    const { code } = await mine.ended();
    assert.match(mine.said(), ENDED);
    assert.deepEqual([code, mine.ran(), h.turns().length], [wait.turn ? 143 : 4, false, wait.turn ? 1 : 0]);
  });

  test(`${name}: ${what} ends with its session where node is a launcher that the session started with no shell between`, { timeout: 360000 }, async t => {
    const h = await lab(t, wait, root, {}, "direct"), mine = await h.wait("mine");
    if (!wait.turn) assert.equal(...mine.above(), "the launcher is a child of the session: zsh replaced itself");
    await mine.kill();
    assert.deepEqual([(await mine.ended()).code, !!mine.said().match(ENDED), mine.ran()], [4, true, false], mine.said());
  });

  test(`${name}: ${what} ends with a session that is a plain node under a shell`, { timeout: 360000 }, async t => {
    const h = await lab(t, wait, root, {}, "bare"), mine = await h.wait("mine");
    await mine.kill(), await mine.ended();
    assert.deepEqual([!!mine.said().match(ENDED), mine.ran()], [true, false]);
  });

  if (what.startsWith("sync.cjs")) test(`${name}: ${what} keeps its longest time beside a session that only a later question told`, { timeout: 360000 }, async t => {
    const h = await lab(t, wait, root, { VERA_OWNER_MS: "500", VERA_SILENT_MS: "15000" }, "first"), mine = await h.wait("mine"), { code, took } = await mine.ended();
    assert.match(mine.said(), /^ended: after [\d.]+ hours, since ps did not tell at once which session started this; start it again$/m);
    assert.ok(code === 4 && took > 13000, `${code} after ${took} ms`);
  });

  test(`${name}: ${what} ends after its longest time where no session can be told, and not before`, { timeout: 360000 }, async t => {
    const h = await lab(t, wait, root, Object.fromEntries(Object.entries(wait.longest).map(([k, v]) => [k, String(v)])), "none"), mine = await h.wait("mine");
    await mine.kill();
    const { code, took } = await mine.ended();
    assert.match(mine.said(), wait.after[1]);
    assert.doesNotMatch(mine.said(), ENDED);
    assert.equal(code, wait.after[0]);
    assert.ok(took > LONGEST / 2, `it ended after ${took} ms`);
    assert.equal(mine.ran(), !!wait.turn, "a check runs without its session told, as before");
  });
}

for (const { name, root } of BOTH) test(`${name}: a wait whose session was gone before ps first answered knows of none, asks no more and keeps its longest time`, { timeout: 360000 }, async t => {
  const h = await lab(t, WAITS["checkswait.cjs"], root, { VERA_OWNER_MS: "2000", VERA_CHECKSWAIT_TIMEOUT_MS: "9000" }, "late"), mine = await h.wait("mine");
  await mine.kill();
  const { code } = await mine.ended();
  assert.deepEqual([code, mine.said().match(ENDED), mine.asked()], [3, null, 2], mine.said());
  const reads = ["4", ""]; // the shell empties the file before it writes its own code
  mine.over = () => reads.shift();
  assert.equal((await mine.ended()).code, 4, "the code that was seen counts");
});

for (const { name, root } of BOTH) test(`${name}: a wait whose session ended between the questions for it and for its command ends at once`, { timeout: 360000 }, async t => {
  const h = await lab(t, WAITS["checkswait.cjs"], root, {}, "between"), mine = await h.wait("mine");
  await mine.kill(), await mine.ended();
  assert.match(mine.said(), ENDED);
});

for (const { name, root } of BOTH) test(`${name}: a gh that takes no SIGTERM holds checkswait.cjs no longer than one call may take, and ends with it`, { timeout: 360000 }, async t => {
  const hangs = (t, root, dir) => { fs.writeFileSync(path.join(dir, "bin/gh"), `#!/usr/bin/env node\nprocess.on("SIGTERM", () => {});\nrequire("fs").writeFileSync("${dir}/gh", String(process.pid));\nsetTimeout(() => process.exit(0), 300000);\n`, { mode: 0o755 }); return [script(root, "checkswait.cjs"), dir, "41"]; };
  let dir = "";
  const h = await lab(t, { args: (t, root, at) => hangs(t, root, dir = at) }, root, { VERA_CHECKSWAIT_GH_TIMEOUT_MS: "3000" }), mine = await h.wait("mine");
  await until("gh to hang", () => fs.existsSync(path.join(dir, "gh")) && fs.readFileSync(path.join(dir, "gh"), "utf8"));
  await mine.kill();
  await mine.ended();
  assert.throws(() => process.kill(Number(fs.readFileSync(path.join(dir, "gh"), "utf8")), 0), { code: "ESRCH" });
});

for (const { name, root } of copies("start-page")) test(`${name}: the server of the start page ends once its session is gone for longer than it may, and the next --start is the session from then on`, { timeout: 360000 }, async t => {
  const env = { VERA_OWNER_MS: "100", VERA_LOST_MS: "1000", VERA_SILENT_MS: "4000" }, h = start.hub(t, root, { serve: false, env }), owner = h.at("start-page.owner"), steps = () => h.run("startsteps.cjs").split(":")[0];
  atEnd(t, () => h.run("startserve.cjs", "--stop"));
  // one: the line that zsh replaces itself by, whose `node` is a launcher.
  const session = async (said, one) => {
    const line = one ? ["/bin/zsh", "-f", "-c", one] : [process.execPath, script(root, "startserve.cjs"), h.at(), "--start"];
    const kid = spawn(process.execPath, ["-e", "console.log(String(require('child_process').execFileSync(...JSON.parse(process.argv[1])))); setTimeout(() => {}, 300000)", JSON.stringify([line[0], line.slice(1)])], { stdio: ["ignore", "pipe", "ignore"], env: { ...process.env, VERA_CYCLE_MS: "40", VERA_START_NOBODY_MS: "60000", ...env, ...(one ? { PATH: h.at() + path.delimiter + process.env.PATH } : {}) } });
    atEnd(t, () => kid.kill("SIGKILL"));
    assert.match(String(await new Promise(done => kid.stdout.once("data", done))), said);
    return { pid: kid.pid, kill: async () => { kid.kill("SIGKILL"); await until("the session to exit", () => kid.signalCode); } };
  };
  launcher(h.at()); const first = await session(/^started/, `node "${script(root, "startserve.cjs")}" "${h.at()}" --start`), page = await start.open(h), { port } = h.live();
  assert.equal(JSON.parse(fs.readFileSync(owner, "utf8")).owner?.pid, first.pid, "not the launcher, which ended with the command"), fs.rmSync(h.at("node"));
  const second = await session(/^running/);
  await first.kill();
  await new Promise(done => setTimeout(done, 3000));
  await page.p.tick();
  assert.deepEqual([h.live().port, page.takes()], [port, true], "the second session lives");
  await second.kill();
  await h.ends(), await until("the server to take its files away", () => !fs.existsSync(owner)); // the page is told first
  await page.p.tick();
  assert.deepEqual([h.live().ended, steps(), h.saved(), fs.existsSync(owner), page.takes()], ["lost", "open", [], false, false]);
  assert.match(page.line(), /^The session of the hub that opened this page has ended.* takes them again\.$/);
  fs.writeFileSync(h.at("ps"), "#!/bin/sh\ncase \"$1\" in -A) rm \"${0%/*}/first\" 2> /dev/null && exit 2; sleep 6;; esac\nexec /bin/ps \"$@\"\n", { mode: 0o755 }), fs.writeFileSync(h.at("first"), ""), env.PATH = h.at() + path.delimiter + process.env.PATH; const third = await session(/^started/); // ps gives no answer at first and is slow then, as on a busy computer
  await page.p.tick();
  assert.deepEqual([steps(), page.takes(), JSON.parse(fs.readFileSync(owner, "utf8")).owner.pid], ["waits", true, third.pid], "the open page finds the new server by itself");
  const from = Date.now(); fs.writeFileSync(owner, JSON.stringify({ owner: null }));
  await h.ends();
  assert.ok(Date.now() - from > 3000, "one whose session nothing tells has the longer limit");
});

// A command that says whom it takes for its session, started by a launcher of node that is the session's child. ps: a shell line that changes what `ps` prints, for the question for the commands or for all of them.
for (const [what, ps, told, given] of [
  ["its words hold spaces, other letters and a backslash", "cat", true],
  ["ps cuts the commands", "case \"$*\" in *args=*) cut -c1-60;; *) cat;; esac", false],
  ["ps gives a name in place of the commands", "case \"$*\" in *args=*) sed 's/^\\( *[0-9]*\\) .*/\\1 (node)/';; *) cat;; esac", false],
  ["ps gives no answer on the commands", "case \"$*\" in *args=*) cat > /dev/null;; *) cat;; esac", false],
  ["a session that is a plain node was given the same words after a flag", "cat", false, true],
  ["what stands above adopts the processes whose parent is gone", "sed \"s/^\\( *$PPID_OF .* \\)[^ ]*node$/\\1\\/usr\\/lib\\/systemd\\/systemd/\"", false],
].map(row => [...row, false])) test(`a launcher of node is told by what it runs, and a doubt names no session: ${what}`, async t => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "waits-end é "))), at = f => path.join(dir, f);
  atEnd(t, () => fs.rmSync(dir, { recursive: true, force: true }));
  if (!given) launcher(dir);
  fs.writeFileSync(at("ps"), `#!/bin/sh\n/bin/ps "$@" | ${ps}\n`, { mode: 0o755 });
  fs.writeFileSync(at("who é.cjs"), `console.log(JSON.stringify(require(${JSON.stringify(script("", "owner.cjs"))}).findOwner()))`);
  const kid = spawn(process.execPath, ["-e", "process.env.PPID_OF = process.pid; require('child_process').spawn('/bin/zsh', ['-f', '-c', process.argv[1]], { stdio: 'inherit' })", `node "${at("who é.cjs")}" "a b" 'é\\x' 한글 41`, ...(given ? [process.execPath, at("who é.cjs"), "a b", "é\\x", "한글", "41"] : [])], { stdio: ["ignore", "pipe", "inherit"], env: { ...process.env, PATH: dir + path.delimiter + process.env.PATH } });
  let out = ""; kid.stdout.on("data", d => out += d), await new Promise(done => kid.on("close", done));
  assert.deepEqual([JSON.parse(out).pid, JSON.parse(out).asked > 0 || JSON.parse(out).asked], [told ? kid.pid : undefined, what.startsWith("what stands") ? null : true]);
});
}); // with a session of its own

test("a wait that knows no session asks for it after 5, 15 and 30 seconds, and then once a minute", t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "waits-end-")), was = process.env.PATH, { findOwner, ownerGone } = require(script("", "owner.cjs")), at = [];
  atEnd(t, () => { process.env.PATH = was; fs.rmSync(dir, { recursive: true, force: true }); });
  fs.writeFileSync(path.join(dir, "ps"), "#!/bin/sh\necho x >> \"${0%/*}/asked\"\nexit 2\n", { mode: 0o755 }), process.env.PATH = dir + path.delimiter + was;
  const asked = () => fs.readFileSync(path.join(dir, "asked"), "utf8").length / 2, from = Date.now(); let now = from, n = 1;
  t.mock.method(Date, "now", () => now);
  const o = findOwner();
  for (; now < from + 180000; now += 1000) if (ownerGone(o), asked() > n) at.push((now - from) / 1000), n = asked();
  assert.deepEqual(at, [5, 20, 50, 110, 170]);
});

test("the time a computer slept is none in which a session was gone", t => {
  const { alone } = require(script("", "owner.cjs")), seen = {}, none = path.join(os.tmpdir(), "no-such-owner"), HOUR = 3600000;
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  const looks = gaps => gaps.map(gap => { now += gap; return alone(none, seen, 60000, false); });
  assert.deepEqual(looks([0, 7 * HOUR, 7 * HOUR]), [false, false, false]);
  assert.equal(looks(Array(6 * 60 - 3).fill(60000)).some(Boolean), false);
  assert.deepEqual(looks([60000]), [true], "six hours, each minute of it awake");
});

test("no call in either channel has a time limit that a program can ignore: each ends by SIGKILL", () => {
  const soft = [], NO_PROGRAM = /runInNewContext|http\.request|const LIMIT = \{ timeout: 1000 \}|^\s*\/\//; // a script's text, a request, a comment
  let limits = 0;
  for (const dir of ["skills/hub/scripts", "skills/hub/templates", "canary/skills/hub/scripts", "canary/skills/hub/templates"]) for (const file of fs.readdirSync(path.join(ROOT, dir)).filter(f => f.endsWith(".cjs"))) {
    for (const line of fs.readFileSync(path.join(ROOT, dir, file), "utf8").split("\n").filter(l => /\btimeout: /.test(l) && !NO_PROGRAM.test(l))) { limits++; if (!/SIGKILL|\.\.\.CALL/.test(line)) soft.push(`${dir}/${file}: ${line.trim().slice(0, 120)}`); }
  }
  assert.ok(limits > 40, `${limits} limits were found`);
  assert.deepEqual(soft, []);
});

test("on Linux the start of a process is told by its ticks, which a clock that is set does not move", t => {
  const { ownerGone, bornOf } = require(script("", "owner.cjs")), real = fs.readFileSync, stat = ticks => `1 (a b) c) S ${Array.from({ length: 18 }, (_, k) => k).join(" ")} ${ticks} 0`;
  let now = "777";
  t.mock.method(fs, "readFileSync", (file, ...more) => String(file).startsWith("/proc/") ? stat(now) : real(file, ...more));
  assert.equal(bornOf(process.pid), "777");
  assert.equal(ownerGone({ pid: process.pid, born: "777", asked: 0 }), false);
  now = "778";
  assert.equal(ownerGone({ pid: process.pid, born: "777", asked: 0 }), true);
});

test("a session that was killed and that nobody reaped is gone, though its id still answers", async t => {
  const { ownerGone } = require(script("", "owner.cjs")), parent = spawn("/bin/sh", ["-c", "sleep 0 & echo $!; exec sleep 60"], { stdio: ["ignore", "pipe", "ignore"] }); // a sleep reaps nothing
  atEnd(t, () => parent.kill("SIGKILL"));
  const pid = Number(await new Promise(done => parent.stdout.once("data", done))), ps = what => spawnSync("/bin/ps", ["-p", String(pid), "-o", what], { encoding: "utf8", env: { ...process.env, LC_ALL: "C", TZ: "UTC" } }).stdout.trim();
  await until("the process to end", () => ps("stat=").startsWith("Z"));
  process.kill(pid, 0);
  assert.equal(ownerGone({ pid, born: ps("lstart="), asked: 0 }), true);
  assert.equal(ownerGone({ pid: process.pid, born: "", asked: Date.now() }), false, "ps is asked once a minute at most");
});

test("sync.cjs and checkturn.cjs, which require nothing of the skill, and owner.cjs hold the same lines that tell an owner", () => {
  const block = file => (fs.readFileSync(path.join(ROOT, file), "utf8").match(/^\/\/ The owner of a wait:[\s\S]*?^\/\/ End of the owner\.$/m) || [""])[0], own = fs.existsSync(script("", "owner.cjs")) ? block("skills/hub/scripts/owner.cjs") : "";
  assert.ok(own, "owner.cjs holds them");
  for (const file of ["skills/hub/templates/sync.cjs", "canary/skills/hub/templates/sync.cjs", "canary/skills/hub/scripts/owner.cjs", "canary/skills/hub/scripts/checkturn.cjs"]) assert.equal(block(file), own, file);
});
