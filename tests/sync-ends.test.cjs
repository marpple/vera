"use strict";
// Keeps true: a sync.cjs that a test started ends once the test process is gone, however that process ended (#723), and
// no other sync does. A signal skips the test's own cleanup (atEnd), and SIGKILL every handler, so the sync watches the
// process that VERA_TEST_PID names. git-env.cjs, which every test file loads first, sets it to the test's own process.
// The starter here is such a test: a process of its own, which the test ends by a signal. What it started is ended by its
// own pid at the end, and only while that pid still runs from this test's folder.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawn, execFileSync } = require("node:child_process");
const { sleep, until, atEnd } = require("./helpers.cjs");

const ROOT = path.join(__dirname, "..");
const COPIES = { Stable: "skills", Canary: "canary/skills" };
// Every way a test starts a sync.cjs that runs on: the loop, the loop detached from the command that started it, and the two waits.
const WAYS = { loop: [], detached: ["--start"], wait: ["--wait"], follow: ["--feedback", "--follow"] };
const ALL = Object.keys(WAYS).sort();
const NO_PID = { loop: "none", detached: "1.5", wait: "1e400", follow: "4294967296" }; // a word, and numbers that no process has
const PAUSE = 3000; // longer than the sync takes between two looks at the process it watches

// Starts each way in a folder of its own, writes the pid of each into the file `pids` as soon as it has it, its own first, and
// stays until it is ended, five minutes at most. `value`: what VERA_TEST_PID is for them, in place of what git-env.cjs set, or for each by its name; null for none.
const STARTER = `"use strict";
const { first, top, ways, value } = JSON.parse(process.argv[2]);
require(first);
const fs = require("node:fs"), path = require("node:path"), { spawn, execFileSync } = require("node:child_process");
const record = (name, pid) => fs.appendFileSync(path.join(top, "pids"), name + " " + pid + "\\n");
record("starter", process.pid);
for (const [name, args] of Object.entries(ways)) {
  const dir = path.join(top, name), command = [path.join(dir, "sync.cjs"), ...args];
  const env = { ...process.env, VERA_CYCLE_MS: "100", VERA_UPDATE_CHECK: "0", VERA_TRANSCRIPTS: path.join(top, "none") };
  const own = value && typeof value === "object" ? value[name] : value;
  if (own === null) delete env.VERA_TEST_PID; else if (own !== undefined) env.VERA_TEST_PID = own;
  if (own !== undefined) env.NODE_OPTIONS = "--require " + JSON.stringify(path.join(path.dirname(first), "longest-life.cjs")); // an end of its own
  if (args[0] === "--start") { execFileSync(process.execPath, command, { env }); record(name, fs.readFileSync(path.join(dir, "sync.pid"), "utf8")); }
  else record(name, spawn(process.execPath, command, { env, stdio: "ignore" }).pid);
}
setTimeout(() => {}, 300000);
`;

// The pids a starter recorded in this folder, by name; a loop whose --start had not returned yet is named by its sync.pid.
function recorded(top) {
  const fs = require("node:fs"), read = file => { try { return fs.readFileSync(top + "/" + file, "utf8"); } catch { return ""; } };
  const pids = Object.fromEntries([...read("pids").matchAll(/^(\w+) (\d+)\n/gm)].map(([, name, pid]) => [name, Number(pid)]));
  return { ...(Number(read("detached/sync.pid")) ? { detached: Number(read("detached/sync.pid")) } : {}), ...pids };
}
// Which of them run: the pid and the folder in its command, so a pid that another program got meanwhile is neither counted nor ended.
function running(top, pids) {
  const command = pid => { try { return require("node:child_process").execFileSync("ps", ["-p", String(pid), "-o", "command="], { encoding: "utf8" }); } catch { return ""; } };
  return Object.keys(pids).filter(name => command(pids[name]).includes(top + (name === "starter" ? "/starter.cjs" : `/${name}/sync.cjs`)));
}

// Ends those that run and returns their names. One may end by itself after it was found, as a sync does once its starter is gone.
function endAll(top, pids) {
  const names = running(top, pids);
  for (const name of names) try { process.kill(pids[name], "SIGKILL"); } catch (e) { if (e.code !== "ESRCH") throw e; }
  return names;
}

// A signal that ends this test leaves the starter, which the syncs watch in place of the test, and some of them watch nothing. So
// a process beside the starter watches the test: once that is gone, it ends what the starter recorded, by the same check, until
// nothing more came for two seconds, and removes the folder. A folder with runs of this file in it (runFolder below) has one too:
// each run removes its own folder there, by its cleanup or by its guard, and this one waits for that.
const GUARD = `"use strict";
const [test, top] = process.argv.slice(2);
${recorded}
${running}
${endAll}
const gone = () => { try { process.kill(Number(test), 0); return false; } catch { return true; } };
const runs = () => ["0", "1"].some(k => { try { return require("node:fs").readdirSync(top + "/" + k).length; } catch { return false; } });
let quiet = 0;
setInterval(() => {
  if (!gone()) return;
  quiet = endAll(top, recorded(top)).length || runs() ? 0 : quiet + 1;
  if (quiet > 8) { require("node:fs").rmSync(top, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); process.exit(0); }
}, 250);
`;

function guarded(top) {
  fs.writeFileSync(path.join(top, "guard.cjs"), GUARD);
  // Detached, so that what ends the group of this test, such as Ctrl-C, leaves it; unref, so that it holds no run.
  const guard = spawn(process.execPath, [path.join(top, "guard.cjs"), String(process.pid), top], { detached: true, stdio: "ignore" });
  guard.unref();
  return guard;
}

// In a run that another run of this file watches (ownRun), the test stays here until that one ended it or is gone itself. Without
// this a slow machine looked for the syncs after the run had ended as it should (#777).
const WATCHER = Number(process.env.SYNC_ENDS_WATCHER);
const held = async () => { while (WATCHER) { try { process.kill(WATCHER, 0); } catch { return; } await sleep(100); } };

async function started(t, copy, value, life) {
  const top = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "sync-ends-")));
  for (const name of Object.keys(WAYS)) {
    fs.mkdirSync(path.join(top, name));
    fs.copyFileSync(path.join(ROOT, COPIES[copy], "hub/templates/sync.cjs"), path.join(top, name, "sync.cjs"));
    fs.writeFileSync(path.join(top, name, "state.js"), 'window.HUB_STATE = { v: 2, runtime: "claude-app", lanes: [] };\n');
  }
  fs.writeFileSync(path.join(top, "starter.cjs"), STARTER);
  const guard = guarded(top);
  const kid = spawn(process.execPath, [path.join(top, "starter.cjs"), JSON.stringify({ first: path.join(__dirname, "git-env.cjs"), top, ways: WAYS, value })], { env: { ...process.env, ...(life && { VERA_TEST_LIFE_MS: life }) }, stdio: ["ignore", "ignore", "inherit"] });
  const gone = () => kid.exitCode !== null || kid.signalCode !== null, left = () => running(top, recorded(top)).filter(name => name !== "starter");
  const end = async signal => { if (!gone()) kid.kill(signal); await until("the starter to exit", gone); };
  atEnd(t, async () => {
    await end("SIGKILL");
    const pids = recorded(top);
    await until("what the starter left to exit", () => !endAll(top, pids).length);
    fs.rmSync(top, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    guard.kill("SIGKILL"); // last: while a step before it fails, the guard still ends what is left after this file
  });
  await until("the starter to start each of them", () => { if (gone()) assert.fail("the starter ended by itself"); return Object.keys(WAYS).every(name => recorded(top)[name]); });
  if (life) return { left };
  const cycle = async name => { const file = path.join(top, name, "live.js"); fs.rmSync(file, { force: true }); await until(`a cycle of the ${name}`, () => fs.existsSync(file)); };
  for (const name of ["loop", "detached"]) await cycle(name);
  assert.deepEqual(left().sort(), ALL, "each of them runs");
  await held();
  return { end, left, cycle, top };
}

for (const copy of Object.keys(COPIES)) {
  for (const signal of ["SIGTERM", "SIGKILL"]) test(`${copy}: what a test started ends once ${signal} ended the test`, async t => {
    const s = await started(t, copy);
    await s.end(signal);
    await until("the syncs to end", () => !s.left().length).catch(() => {});
    assert.deepEqual(s.left(), [], "these still run 30 s after their test");
    assert.ok(!fs.existsSync(path.join(s.top, "loop", "sync.pid")), "the loop ended as --stop ends it, and took its sync.pid along");
  });

  for (const [value, what] of [[null, "without VERA_TEST_PID"], [NO_PID, "with a VERA_TEST_PID that is no process id"]]) test(`${copy}: a loop started ${what} goes on after its starter is gone`, async t => {
    const s = await started(t, copy, value);
    await s.end("SIGKILL");
    await sleep(PAUSE);
    assert.deepEqual(s.left().filter(name => ["detached", "loop"].includes(name)).sort(), ["detached", "loop"], "no loop ended with the starter"); // a wait does: waits-end.test.cjs
    for (const name of ["loop", "detached"]) await s.cycle(name);
  });

  test(`${copy}: a sync goes on while the test that started it lives`, async t => {
    const s = await started(t, copy);
    await sleep(PAUSE);
    assert.deepEqual(s.left().sort(), ALL, "none of them ended before the test");
    for (const name of ["loop", "detached"]) await s.cycle(name);
  });
}

test("a sync started without VERA_TEST_PID here ends by itself when its longest life is over, though nothing else ends it", async t => {
  const s = await started(t, "Stable", null, "6000");
  await until("the syncs to end", () => !s.left().length).catch(() => {});
  assert.deepEqual(s.left(), [], "these still run, while their starter lives");
});

// This file's own tests start syncs that watch no test or the starter: a signal that ends the file must leave none of them either.
// Each run here is this file with one of its tests, in a temp folder of its own.
function runFolder(t) {
  const temp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "sync-ends-run-")));
  for (const k of ["0", "1"]) fs.mkdirSync(path.join(temp, k));
  const guard = guarded(temp);
  atEnd(t, () => { fs.rmSync(temp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); guard.kill("SIGKILL"); });
  return temp;
}
function ownRun(pattern, dir) {
  const env = { ...process.env, TMPDIR: dir, SYNC_ENDS_WATCHER: String(process.pid) };
  delete env.NODE_TEST_CONTEXT; // a run of its own, not a part of this one
  return spawn(process.execPath, ["--test-name-pattern", pattern, __filename], { env, stdio: "ignore" });
}
for (const signal of ["SIGTERM", "SIGKILL"]) test(`${signal} to a run of this file leaves none of what its tests started`, async t => {
  const temp = runFolder(t);
  const runs = ["without VERA_TEST_PID", "while the test that started it lives"].map((name, k) => {
    const kid = ownRun(`^Stable: .*${name}`, path.join(temp, String(k)));
    const top = () => { const name = fs.readdirSync(path.join(temp, String(k))).find(n => n.startsWith("sync-ends-")); return name ? path.join(temp, String(k), name) : ""; };
    return { name, kid, top, pids: {}, gone: () => kid.exitCode !== null || kid.signalCode !== null };
  });
  atEnd(t, async () => {
    for (const r of runs) {
      if (!r.gone()) r.kid.kill("SIGKILL");
      await until("the run to exit", () => r.gone() && !endAll(r.at, r.pids).length);
    }
  });
  await held(); // the test below watches a run of this one
  for (const r of runs) {
    await until("the run to start its syncs", () => { if (r.gone()) assert.fail("the run ended by itself"); r.at = r.top(); r.pids = r.at ? recorded(r.at) : {}; return running(r.at, r.pids).length === ALL.length + 1; });
    r.kid.kill(signal);
  }
  const left = () => runs.flatMap(r => running(r.at, r.pids).map(name => `${name} of "${r.name}"`));
  await until("what the runs started to end", () => !left().length).catch(() => {});
  assert.deepEqual(left(), [], "these still run 30 s after the run of this file");
  await until("the guards to remove the folders, their last step", () => !runs.some(r => fs.existsSync(r.at)));
});

// The two tests above have a folder and runs of their own. A signal that ends the file while one of them goes on leaves none of that either.
test("a signal to this file while it watches such runs leaves no folder", async t => {
  const temp = runFolder(t), kids = ["SIGTERM", "SIGKILL"].map((signal, k) => ({ signal, dir: path.join(temp, String(k)), kid: ownRun("^SIGKILL to a run", path.join(temp, String(k))) }));
  const gone = ({ kid }) => kid.exitCode !== null || kid.signalCode !== null;
  atEnd(t, async () => { for (const r of kids) if (!gone(r)) r.kid.kill("SIGKILL"); await until("the runs to exit", () => kids.every(gone)); });
  const inside = (...dir) => { try { return fs.readdirSync(path.join(...dir)).filter(name => name.startsWith("sync-ends-")); } catch { return []; } };
  for (const r of kids) {
    await until("the run to start its own", () => { if (gone(r)) assert.fail("the run ended by itself"); const [own] = inside(r.dir); return own && ["0", "1"].every(k => inside(r.dir, own, k).length); });
    r.kid.kill(r.signal);
  }
  await until("the folders to be removed", () => !kids.some(r => inside(r.dir).length)).catch(() => {});
  assert.deepEqual(kids.map(r => [r.signal, inside(r.dir)]), [["SIGTERM", []], ["SIGKILL", []]], "these folders are still there");
});

test("each test process names itself in VERA_TEST_PID, whatever it inherits", () => {
  assert.equal(process.env.VERA_TEST_PID, String(process.pid));
  const said = execFileSync(process.execPath, ["-e", 'require(process.argv[1]); console.log(process.env.VERA_TEST_PID === String(process.pid))', path.join(__dirname, "git-env.cjs")], { encoding: "utf8" });
  assert.equal(said, "true\n");
});

// The starts of a sync.cjs in a text whose environment does not hand VERA_TEST_PID on. Read from the call: with no `env` the
// sync inherits it; an environment has it that spreads process.env, or an object that does, or names it. A name stands for the
// value it was given last above the call, and the sync may be named by such a name too. Options given as a name are not seen.
function uncovered(text) {
  const inside = at => { // the text from here to the bracket that closes the one before it
    let i = at, quote = "";
    for (let depth = 1; depth && i < text.length; i++) {
      if (quote) { if (text[i] === "\\") i++; else if (text[i] === quote) quote = ""; }
      else if (/["'`]/.test(text[i])) quote = text[i];
      else depth += "([{".includes(text[i]) ? 1 : ")]}".includes(text[i]) ? -1 : 0;
    }
    return text.slice(at, i - 1);
  };
  const given = (name, before) => {
    const last = [...text.slice(0, before).matchAll(new RegExp(`(?<![\\w.])${name} = `, "g"))].at(-1), from = last && last.index + last[0].length;
    return last && { at: last.index, value: text[from] === "{" ? `{${inside(from + 1)}}` : text.slice(from).split("\n", 1)[0] };
  };
  const full = (value, at) => /\.\.\.process\.env\b|\bVERA_TEST_PID\b/.test(value)
    || [...value.matchAll(/(?:^|\.\.\.)(?:\w+\.)*(\w+)/g)].some(([, name]) => { const g = given(name, at); return g && full(g.value, g.at); });
  return [...text.matchAll(/(?<![\w"'`])(?:spawn|spawnSync|execFile|execFileSync)\(/g)].flatMap(({ 0: { length }, index }) => {
    const args = inside(index + length), names = args.replace(/(["'`])(?:\\.|(?!\1).)*\1/g, "").match(/(?<![\w.])[A-Za-z]\w*/g) || [];
    if (!/sync\.cjs|\bsync\b/i.test(args) && !names.some(name => /sync\.cjs/.test(given(name, index)?.value))) return [];
    const env = /\benv(?::\s*(\{|[\w.]+)|\s*[,}])/.exec(args);
    if (!env) return [];
    const value = env[1] === "{" ? `{${inside(index + length + env.index + env[0].length)}}` : env[1] || "env";
    return full(value, index) ? [] : [text.slice(index, index + length) + args + ")"];
  });
}

test("no test starts a sync.cjs with an environment that leaves VERA_TEST_PID out", () => {
  const own = 'spawn(process.execPath, [path.join(dir, "sync.cjs")], { env: { PATH: bin } });';
  assert.equal(uncovered(own).length, 1, "an environment written from nothing is found");
  assert.equal(uncovered(`const env = { PATH: bin };\n${own.replace("{ PATH: bin }", "env")}`).length, 1, "and so is one with a name");
  assert.equal(uncovered(own.replace("env: { PATH: bin }", 'stdio: "ignore"')).length, 0);
  assert.equal(uncovered(own.replace("PATH: bin", "...process.env, PATH: bin")).length, 0);
  assert.equal(uncovered(`const env = { ...process.env, PATH: bin };\n${own.replace("env: { PATH: bin }", "env")}`).length, 0);
  const env = "const env = { ...process.env };\nrun(env);\n";
  assert.equal(uncovered(`${env}function b() {\n  const env = { PATH: bin };\n  ${own.replace("{ PATH: bin }", "env")}\n}`).length, 1, "and one whose name is a full one's elsewhere in the file");
  assert.equal(uncovered(own.replaceAll(", ", ",\n  ")).length, 1, "and one whose call stands on several lines");
  assert.equal(uncovered(`const SCRIPT = path.join(dir, "sync.cjs");\n${own.replace('path.join(dir, "sync.cjs")', "SCRIPT")}`).length, 1, "and one that names the sync by a variable");
  assert.equal(uncovered(`${env}const more = { ...env, PATH: bin };\n${own.replaceAll(", ", ",\n  ").replace("{ PATH: bin }", "more")}`).length, 0);
  const found = fs.readdirSync(__dirname).filter(name => name.endsWith(".cjs") && name !== path.basename(__filename))
    .flatMap(name => uncovered(fs.readFileSync(path.join(__dirname, name), "utf8")).map(call => `${name}: ${call.trim()}`));
  assert.deepEqual(found, [], "start the environment with ...process.env, or give it VERA_TEST_PID: process.env.VERA_TEST_PID");
});

// The texts in quotes of a script, which is what it starts other programs with; what a template fills in stands as "$" in it.
function texts(code) {
  const next = /\/\/.*|\/\*[^]*?\*\/|"(?:\\[^]|[^"\\])*"|'(?:\\[^]|[^'\\])*'|(?<!\.)\b(?:return|typeof|case|of|in)\b\s*|[\w$)\]]+\s*(?:\/(?![/*]))?|\/(?:\\.|\[(?:\\.|[^\]\\])*\]|[^/\\\n[])+\/\w*|[^]/y, out = [];
  let at = 0;
  const script = inside => {
    for (let depth = 0; at < code.length;) {
      next.lastIndex = at;
      const [part] = next.exec(code);
      at = next.lastIndex;
      if (part === "`") template(); else if (part === "{") depth++; else if (part === "}" && !depth--) return assert.ok(inside, "a bracket too many"); else if (/^["'][^]/.test(part)) out.push(part);
    }
    assert.ok(!inside, "a template without an end");
  };
  const template = () => {
    const from = out.push("") - 1;
    for (; code[at] !== "`"; at++) if (code.startsWith("${", at)) { at += 2; script(true); at--; out[from] += "$"; } else out[from] += code[at] === "\\" ? code[at] + code[++at] : code[at] ?? assert.fail("a template without an end");
    at++;
  };
  script();
  return out.map(text => text.replaceAll("\\n", "\n"));
}

// What keeps a program running, in the spellings listed in HOLDS: this check knows only those. A node ends with a timer that exits, a shell loop
// with a count. Each other one is named here with what ends it, also when the test was ended by SIGKILL. These names are no stand-ins.
const SCRIPT = "a script of the folder that its #! line starts: the next run ends it (run-folder.cjs)", HOLDS = [
  [/\bsetInterval\(|\.listen\(|process\.stdin|Atomics\.wait\(|\b(?:while|for) ?\(.*\b(?:setTimeout|sleep)\(/g, /setTimeout\(\(\) => process\.exit\(\d\), \d+\)/], [/\b(?:while|until) [^;]*; do (?:\/bin\/)?sleep|\btail -f|\bsleep infinity|<>/g, / -lt \d+ /]];
const NAMED = {
  'answers.test.cjs: while [ -f "$" ]; do sleep': SCRIPT, "canary-update-first.test.cjs: Atomics.wait(": SCRIPT, "canary-move.test.cjs: Atomics.wait(": "STEPS: it looks at the clock, and ends after five minutes", "codereview.test.cjs: Atomics.wait(": SCRIPT, "startfacts.test.cjs: until [ -s '$' ]; do /bin/sleep": SCRIPT, 'sync-loop.test.cjs: while [ -d "$BIN" ] && [ ! -f "$BIN/go-$n" ]; do sleep': SCRIPT,
  "run-folder.test.cjs: <>": "a node that gets it has longest-life.cjs", "statusline.test.cjs: process.stdin": "its input closes with the process that started it", "sync-ends.test.cjs: setInterval(": "GUARD: it ends once its test is gone and its folder is empty" };
test("no stand-in of a test waits in a listed spelling without an end, but those named here with what ends them", () => {
  const found = fs.readdirSync(__dirname).filter(name => name.endsWith(".cjs")).flatMap(name => texts(fs.readFileSync(path.join(__dirname, name), "utf8")).flatMap(text => HOLDS.flatMap(([waits, ends]) => ends.test(text) || /^.[\w.-]+\.cjs: /.test(text) ? [] : [...text.matchAll(waits)].map(([wait]) => `${name}: ${wait}`))));
  // A program and its words can stand in texts of their own, as tail and its -f: such a list is read as one line too.
  for (const name of fs.readdirSync(__dirname).filter(name => name.endsWith(".cjs"))) for (const [list] of fs.readFileSync(path.join(__dirname, name), "utf8").matchAll(/(?:"[^"\n]*", ?\[?)+"[^"\n]*"/g))
    for (const [wait] of list.replace(/", ?\[?"/g, " ").matchAll(HOLDS[1][0])) if (!list.includes(wait)) found.push(`${name}: ${wait}`);
  assert.deepEqual(found.sort(), Object.keys(NAMED).sort(), "give it an end of its own, or name it here with what ends it");
});
