"use strict";
// check-turns: the full checks of workers and reviewers take turns on one machine. An agent runs one line of two parts, the script
// and then the check as its own command: `node "<skill>/scripts/checkturn.cjs"; <the full check>`. The script takes no command and
// runs none: it waits until a place is free, takes it for the shell that runs the line, and ends; the place is free once that shell
// and its process group are gone. The places are the user's, in the cache folder, for every hub, repository and channel.
// Each line here runs as an agent's tool runs it: `sh -c` in a process group of its own, over a cache folder of the test.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawn, spawnSync } = require("node:child_process");
const { copies, stableHas, whileExperiment } = require("./channel.cjs");
const { until, atEnd, sleep, launcher } = require("./helpers.cjs");
const { endOwn, held } = require("./own.cjs");

const ROOT = path.join(__dirname, ".."), FEATURE = "check-turns";
const text = (root, file) => fs.readFileSync(path.join(ROOT, root, "skills/hub", file), "utf8");
// The protocol's rule 5 as a worker gets it, and how it joins the two parts of the line.
const rule5 = root => (text(root, "references/worker-spec.md").match(/^5\. VERIFICATION IS REQUIRED\..*(?:\n   .*)*/m) || [""])[0];
const joined = root => (rule5(root).match(/`<turn line>(\W{1,4})<the full check>`/) || [])[1];
const check = (name, s = 0.3) => `echo "begin ${name}" >> "$LOG"; sleep ${s}; echo "end ${name}" >> "$LOG"`;
// A check that ends when the test opens it (lab's `open`), or after five minutes where a signal ended the test: on a loaded machine no sleep is long enough to tell who ran beside whom.
const gate = name => `echo "begin ${name}" >> "$LOG"; n=0; while [ ! -e "$LOG.${name}" ] && [ $((n += 1)) -lt 6000 ]; do sleep 0.05; done; echo "end ${name}" >> "$LOG"`;

// A cache folder, a log the checks write, and `line(check, o)`: the line of rule 5, whose result is `done`.
function lab(t, root, env = {}) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "vera-turns-"))), log = path.join(dir, "log"), lines = [];
  const script = path.join(ROOT, root, "skills/hub/scripts/checkturn.cjs"), places = path.join(dir, "cache", "vera-check-turns");
  atEnd(t, () => fs.rmSync(dir, { recursive: true, force: true }));
  atEnd(t, () => { endOwn(lines); });
  const line = (what, o = {}) => {
    fs.mkdirSync(path.join(dir, o.cwd || "a"), { recursive: true });
    const p = spawn("/bin/sh", ["-c", `${o.turn || `node "${script}"`}${joined(root) || "; "}${what}`], { cwd: path.join(dir, o.cwd || "a"), detached: true,
      env: { ...process.env, VERA_CACHE_DIR: path.join(dir, "cache"), VERA_CHECK_TURN_MINUTES: "1", VERA_CHECK_TURN_LOOK_MS: "200", LOG: log, ...env, ...o.env }, stdio: [o.input ? "pipe" : "ignore", "pipe", "pipe"] });
    const out = [], err = [];
    if (o.input) p.stdin.end(o.input);
    p.stdout.on("data", d => out.push(d)), p.stderr.on("data", d => err.push(d)), lines.push(p.group = held(p));
    p.err = () => Buffer.concat(err).toString();
    p.done = new Promise(r => p.on("close", (code, signal) => r({ code, signal, out: Buffer.concat(out), err: p.err() })));
    return p;
  };
  // The newest list of the places folder, in order: who holds a place (`at`) and who waits.
  const turns = () => { try { const n = Math.max(...fs.readdirSync(places).map(f => +(f.match(/^turns\.(\d+)\.json$/) || [])[1]).filter(Boolean));
    return Object.assign(JSON.parse(fs.readFileSync(path.join(places, `turns.${n}.json`), "utf8")), { n }); } catch { return Object.assign([], { n: 0 }); } };
  const put = list => (fs.mkdirSync(places, { recursive: true }), fs.writeFileSync(path.join(places, `turns.${turns().n + 1}.json`), JSON.stringify(list)));
  const read = () => (fs.existsSync(log) ? fs.readFileSync(log, "utf8").trim().split("\n") : []);
  const holds = (p, n = 1) => until(`${n} place(s) taken`, () => !p.err().includes("without") && turns().filter(e => e.at).length === n && turns());
  // Until `taken` hold a place and `waiting` wait, and each that holds one has begun its check.
  const stand = (taken, waiting) => until(`${taken} at their checks and ${waiting} waiting`, () => turns().length === taken + waiting && turns().filter(e => e.at).length === taken && read().length === taken);
  return { dir, script, line, turns, put, read, holds, stand, open: (...names) => names.forEach(n => fs.writeFileSync(`${log}.${n}`, "")), end: p => endOwn([p.group]), waits: n => until(`${n} waiting`, () => turns().filter(e => !e.at).length === n && turns()) };
}

for (const { name, root } of copies(FEATURE)) {
  test(`${name}: two full checks started at the same time from two folders run one after the other`, async t => {
    const { dir, line, read, stand, open } = lab(t, root), both = [line(gate("a"), { cwd: "a" }), line(gate("b"), { cwd: "b" })];
    // An entry in the list is not yet a line on stderr: the script looks at the list once more before it says whom it waits for, and a
    // check that ended in between is gone from it. So a gate opens only after the one behind it has said so.
    await stand(1, 1), await until("the second says that it waits", () => both.some(p => p.err().includes("turn: waiting"))), await sleep(300);
    assert.equal(read().length, 1, "the second has not begun while the first runs");
    open("a", "b");
    const [a, b] = await Promise.all(both.map(p => p.done));
    assert.match(read().join(" "), /^begin (\w) end \1 begin (\w) end \2$/);
    const [first, second] = read()[0] === "begin a" ? [a, b] : [b, a], other = path.join(dir, read()[0].slice(-1));
    assert.match(first.err, /^turn: taken at once\n$/);
    assert.match(second.err, /^turn: waiting for the full check in (.+) since \d{4}-\d\d-\d\dT[\d:.]+Z, 0 before this one\nturn: taken after \d+ s\n$/);
    assert.equal(second.err.match(/in (.+) since/)[1], other, "it names the folder of the check it waits for");
    assert.deepEqual([a.out.length, b.out.length, a.code, b.code], [0, 0, 0, 0], "the script writes nothing to stdout");
  });

  test(`${name}: three full checks run in the order they asked, and a list entry holds the folder and the times, nothing of the command`, async t => {
    const { dir, line, read, holds, waits, open } = lab(t, root), a = line(gate("a"), { cwd: "a" });
    await holds(a);
    const b = line(check("b"), { cwd: "b" });
    await waits(1);
    const c = line(check("c"), { cwd: "c" }), list = await waits(2);
    assert.deepEqual(list.map(e => [e.cwd, typeof e.pid, typeof e.since, Boolean(e.at)]), [["a", true], ["b", false], ["c", false]].map(([f, at]) => [path.join(dir, f), "number", "string", at]));
    assert.deepEqual([...new Set(list.flatMap(Object.keys))].sort(), ["at", "born", "by", "cwd", "group", "pid", "since"]);
    await until("c says that it waits behind a", () => c.err().includes(`in ${dir}/a since`));
    open("a");
    const last = await c.done;
    assert.deepEqual(read().filter(l => l.startsWith("begin")), ["begin a", "begin b", "begin c"]);
    assert.deepEqual(last.err.match(/in .+ since/g), [`in ${dir}/a since`, `in ${dir}/b since`], "one line for each check it waited for");
    assert.match(last.err, /^turn: waiting .*, 1 before this one\n/);
  });

  test(`${name}: the line's exit code, its end by a signal and its output are the check's own`, async t => {
    const { line } = lab(t, root);
    for (const code of [0, 1, 130]) {
      const r = await line(`printf 'o\\0ut\\n'; printf 'e\\0rr' >&2; exit ${code}`).done;
      assert.deepEqual([r.code, r.signal, r.out, r.err], [code, null, Buffer.from("o\0ut\n"), "turn: taken at once\ne\0rr"]);
    }
    assert.deepEqual(await line("kill -TERM $$").done.then(r => [r.code, r.signal, r.err]), [null, "SIGTERM", "turn: taken at once\n"]);
  });

  test(`${name}: a shell killed while its check still runs keeps the place until its process group is gone`, async t => {
    const { line, read, holds, waits, end } = lab(t, root), a = line('sleep 60 >/dev/null 2>&1 & echo up >> "$LOG"; wait');
    await holds(a), await until("the check runs", () => read().length);
    a.kill("SIGKILL");
    assert.equal((await a.done).signal, "SIGKILL");
    const b = line(check("b"));
    await waits(1), await sleep(900);
    assert.deepEqual(read(), ["up"], "the check the shell left behind still runs, so the next one waits");
    end(a);
    assert.equal((await b.done).code, 0);
    assert.deepEqual(read(), ["up", "begin b", "end b"]);
  });

  for (const signal of ["SIGTERM", "SIGHUP", "SIGKILL"]) test(`${name}: a script ended by ${signal} while it waits lets its check run and holds up nobody`, async t => {
    const { script, line, read, holds, waits, end } = lab(t, root), a = line("sleep 60");
    await holds(a);
    const b = line(`${check("b", 60)}`, { cwd: "b" }), [, waiting] = await waits(1);
    endOwn([{ pid: waiting.pid, at: Date.parse(waiting.since), words: script }], signal);
    await until("b's check runs without a turn", () => read().includes("begin b"));
    const c = line(check("c"), { cwd: "c" });
    await waits(1), end(a);
    assert.equal((await c.done).code, 0, "c waited for a alone");
    assert.deepEqual([read(), b.exitCode], [["begin b", "begin c", "end c"], null]);
  });

  test(`${name}: a place whose owner is gone, or whose process id another program got, is free`, async t => {
    const { dir, line, put } = lab(t, root), gone = spawnSync("true").pid, at = new Date().toISOString();
    for (const owner of [{ pid: gone, born: "Thu Dec 31 10:00:00 2026" }, { pid: process.pid, born: "Thu Jan  1 00:00:00 1970" }]) {
      put([{ ...owner, group: true, cwd: dir, since: at, at }, { ...owner, group: false, cwd: dir, since: at, at: null }]);
      assert.equal((await line("true").done).err, "turn: taken at once\n");
    }
  });

  test(`${name}: five that ask for the last place at the same moment never run two checks at once, many times over`, async t => {
    const busy = 'mkdir "$LOG.busy" 2>/dev/null || echo clash >> "$LOG"; sleep 0.45; rmdir "$LOG.busy"; echo done >> "$LOG"';
    for (const round of [1, 2, 3]) { // one after the other, and with a bound that the last, behind four others, does not reach on a slow machine
      const { line, read, turns } = lab(t, root, { VERA_CHECK_TURN_MINUTES: "5" });
      await Promise.all([1, 2, 3, 4, 5].map(k => line(busy, { cwd: `w${k}` }).done));
      assert.deepEqual(read(), Array(5).fill("done"), `round ${round}`);
      assert.ok(turns().n >= 10, "each asked and took its place in a step of the list of its own");
    }
  });

  test(`${name}: of many that ask at the same moment no step is lost from the list, round after round`, async t => {
    // With a place for each, all add themselves and take their places at once: a list that one wrote over another's (a rename or a copy in
    // place of the link that one process alone can make) leaves a running check without its place. One round after the other, and a long
    // wait in each: on a loaded machine eight scripts at once need most of a minute, and no place may run out meanwhile.
    for (const round of [1, 2, 3]) {
      const { line, read, turns, open } = lab(t, root, { VERA_CHECK_PLACES: "8", VERA_CHECK_TURN_MINUTES: "5" }), all = Array.from({ length: 8 }, (_, k) => line(gate("all"), { cwd: `w${k}` }));
      await until("each began its check", () => read().length === 8, 90000);
      assert.equal(turns().filter(e => e.at).length, 8, `round ${round}: each check that runs has its place in the list`);
      open("all"), await Promise.all(all.map(p => p.done));
    }
  });

  test(`${name}: with two places two checks run at once and the third waits`, async t => {
    const { line, read, stand, open } = lab(t, root, { VERA_CHECK_PLACES: "2" }), all = ["a", "b", "c"].map(k => line(gate(k), { cwd: k }));
    await stand(2, 1), await sleep(300);
    assert.equal(read().length, 2, "the third has not begun");
    open("a", "b", "c"), await Promise.all(all.map(p => p.done));
    assert.match(read().join(" "), /^begin \w begin \w end \w (begin \w end \w|end \w begin \w) end \w$/);
  });

  test(`${name}: where the places cannot be kept, the script says so and the check runs`, async t => {
    const { dir, line } = lab(t, root);
    fs.writeFileSync(path.join(dir, "file"), "");
    const r = await line("exit 3", { env: { VERA_CACHE_DIR: path.join(dir, "file") } }).done;
    assert.deepEqual([r.code, r.out.length], [3, 0]);
    assert.match(r.err, /^turn: cannot keep the places \(E\w+\); the check runs without a turn\n$/);
  });

  test(`${name}: the script runs nothing of its arguments or its input`, async t => {
    const { dir, line, read } = lab(t, root), mark = path.join(dir, "mark");
    const r = await line(check("a", 0), { turn: `node "${path.join(ROOT, root, "skills/hub/scripts/checkturn.cjs")}" touch "${mark}" -e 'require("fs").writeFileSync("${mark}", "")' --run "touch ${mark}"`, input: `touch ${mark}\n` }).done;
    assert.deepEqual([r.err, read(), fs.existsSync(mark)], ["turn: taken at once\n", ["begin a", "end a"], false]);
    const source = text(root, "scripts/checkturn.cjs");
    assert.deepEqual(source.replace(/(\/m|\bre)\.exec\(/g, "").replace("process.argv0.split(\" \").length", "").replace("process.argv.slice(1).join(\" \").match(", "").match(/\b(exec\w*|spawn\w*|fork|eval|Function)\(|process\.(argv|stdin)/g), ["execFileSync(", "execFileSync(", "execFileSync("], "it reads neither but to tell a launcher of node by the same words, and starts two programs");
    assert.deepEqual(source.match(/execFileSync\([^,]+,/g), ['execFileSync("ps",', 'execFileSync("ps",', 'execFileSync("vm_stat",'], "each by its name");
  });

  test(`${name}: nobody waits longer than the bound, and no place is held longer`, async t => {
    // Only the line whose wait is measured has the short bound: under it a line that must take a place gives it up when node or ps starts
    // slowly, and for the same reason the line that waits may reach its bound before it has said whom it waits for. The others have the
    // lab's minute, and what counts no more is two minutes old.
    const { line, read, holds, turns, put, end } = lab(t, root), a = line("sleep 60"), old = new Date(Date.now() - 120000).toISOString();
    const [held] = await holds(a);
    put([{ ...held, at: new Date(Date.now() + 60000).toISOString() }]);
    const b = await line(check("b", 0), { cwd: "b", env: { VERA_CHECK_TURN_MINUTES: "0.02" } }).done;
    assert.match(b.err, /^(turn: waiting .*\n)?turn: waited 0\.02 min, the longest \(VERA_CHECK_TURN_MINUTES\); the check runs without a turn\n$/);
    assert.deepEqual([read(), a.exitCode, turns().length], [["begin b", "end b"], null, 1], "b ran beside a, and left the list");
    put([{ ...held, at: old }]);
    assert.equal((await line("true").done).err, "turn: taken at once\n", "a shell that lives on after its check holds its place no longer than the bound");
    put([{ pid: process.pid, born: "", group: false, cwd: "/", since: old, at: null }]);
    assert.equal((await line("true").done).err, "turn: taken at once\n", "nor does one that waits and never takes its turn stand in front for longer");
    end(a);
  });

  test(`${name}: a script that waits asks ps once in two seconds, and no more`, async t => {
    const { dir, line, holds, waits, end } = lab(t, root), a = line("sleep 60"), bin = path.join(dir, "bin"), log = path.join(dir, "asked");
    fs.mkdirSync(bin), fs.writeFileSync(path.join(bin, "ps"), `#!/bin/sh\necho x >> "${log}"\nexec /bin/ps "$@"\n`, { mode: 0o755 });
    await holds(a), line("true", { cwd: "b", env: { VERA_CHECK_TURN_LOOK_MS: "", PATH: `${bin}:${process.env.PATH}` } });
    await waits(1);
    const asked = () => fs.readFileSync(log, "utf8").split("x").length - 1, first = asked(), began = Date.now();
    await until("it to ask four times more", () => asked() >= first + 4);
    assert.ok(Date.now() - began > 5500, `it asked four times in ${Date.now() - began} ms`); // a slow machine only takes longer
    end(a);
  });

  test(`${name}: a shell that asks again gives its earlier place back`, async t => {
    const { line } = lab(t, root), turn = `node "${path.join(ROOT, root, "skills/hub/scripts/checkturn.cjs")}"`;
    assert.equal((await line(`${check("a", 0)}; ${turn}; ${check("b", 0)}`).done).err, "turn: taken at once\nturn: taken at once\n", "a shell that runs many lines waits for none of its own");
  });

  test(`${name}: a ps that does not answer holds no check up`, async t => {
    const { dir, line, read } = lab(t, root), bin = path.join(dir, "bin");
    fs.mkdirSync(bin), fs.writeFileSync(path.join(bin, "ps"), "#!/bin/sh\nexec sleep 600\n", { mode: 0o755 });
    // The script gives ps 20 seconds to name its session and five for each later question; the rest of the wait is for a node that starts slowly. The stand-in outlasts both.
    let late; const r = await Promise.race([line(check("a", 0), { env: { PATH: `${bin}:${process.env.PATH}` } }).done, new Promise(done => (late = setTimeout(done, 80000)))]);
    clearTimeout(late);
    assert.deepEqual([r ? r.err : "the script did not end", read()], ["turn: taken at once\n", ["begin a", "end a"]]);
  });

  // A launcher, as Volta's, ends with the script: a place in its name is free before the check began.
  for (const [what, fails] of [["the processes", "-A"], ["the commands", "args="]]) test(`${name}: behind a launcher of node a place that is free at once is the shell's, also where ps gave no answer on ${what} at first`, async t => {
    const { dir, line, read, open, holds } = lab(t, root), bin = path.join(dir, "bin"), env = { PATH: `${bin}:${process.env.PATH}` };
    fs.mkdirSync(bin), launcher(bin), fs.writeFileSync(path.join(bin, "first"), "");
    fs.writeFileSync(path.join(bin, "ps"), `#!/bin/sh\ncase "$*" in *${fails}*) rm "${bin}/first" 2> /dev/null && exit 2;; esac\nexec /bin/ps "$@"\n`, { mode: 0o755 });
    const a = line(gate("a"), { env });
    await until("its check to begin", () => read().length);
    const b = line(check("b"), { cwd: "b", env });
    await until("the second to be told its place", () => /turn: /.test(b.err()));
    assert.match(b.err(), /^turn: waiting for the full check in /);
    assert.deepEqual([fs.existsSync(path.join(bin, "first")), (await holds(a))[0].pid, read()], [false, a.pid, ["begin a"]]);
    open("a"), await b.done;
    assert.deepEqual(read(), ["begin a", "end a", "begin b", "end b"]);
  });

  test(`${name}: behind a launcher of node a ps that never answers keeps no check from running`, async t => {
    const { dir, line, read } = lab(t, root), bin = path.join(dir, "bin");
    fs.mkdirSync(bin), launcher(bin), fs.writeFileSync(path.join(bin, "ps"), "#!/bin/sh\nexit 2\n", { mode: 0o755 });
    const r = await line(check("a", 0), { env: { PATH: `${bin}:${process.env.PATH}` } }).done;
    assert.deepEqual([r.err, read()], ["turn: taken at once\n", ["begin a", "end a"]]);
  });

  test(`${name}: the check runs when the script is missing, with the join the protocol gives`, async t => {
    const { dir, line, read } = lab(t, root), r = await line(`${check("a", 0)}; exit 7`, { turn: `node "${path.join(dir, "gone.cjs")}"` }).done;
    assert.deepEqual([joined(root), r.code, read()], ["; ", 7, ["begin a", "end a"]]);
  });

  test(`${name}: below high the worktree's rules allow the one line and nothing else of the script, from a folder with a space in its name`, async t => {
    const { dir, line } = lab(t, root), skill = path.join(dir, "a skill", "scripts"), wt = path.join(dir, "wt");
    fs.cpSync(path.join(ROOT, root, "skills/hub/scripts"), skill, { recursive: true }), spawnSync("git", ["init", "-q", wt]);
    const allow = (...args) => spawnSync(process.execPath, [path.join(skill, "allow.cjs"), ...args], { encoding: "utf8" });
    const turn = allow("turn"), own = () => JSON.parse(fs.readFileSync(path.join(wt, ".claude/settings.local.json"), "utf8")).permissions.allow.filter(r => r.includes("checkturn"));
    assert.deepEqual([turn.status, turn.stdout], [0, `node "${skill}/checkturn.cjs"\n`]);
    for (const level of ["very-low", "low", "medium"]) {
      assert.equal(allow("write", wt, level).status, 0);
      assert.deepEqual(own(), [`Bash(${turn.stdout.trim()})`], level);
      assert.ok(!fs.readFileSync(path.join(wt, ".codex/rules/vera-hub.rules"), "utf8").includes("checkturn"), "a Codex prefix rule cannot end a command: none");
    }
    assert.equal(allow("write", wt, "high").status, 0);
    assert.deepEqual(own(), [], "high allows Bash already");
    assert.equal(allow("write", wt, "low").status + allow("remove", wt).status + allow("check", wt).status, 0, "remove and check cover the rule");
    assert.equal((await line("true", { turn: turn.stdout.trim() }).done).err, "turn: taken at once\n");
    // A character the shell reads inside double quotes, and one a Bash rule reads as a pattern (a * there is a wildcard) or as its own end.
    for (const folder of ["a $(x) skill", "a*b skill", "a (b) skill", "a:b skill"]) {
      const odd = path.join(dir, folder);
      fs.cpSync(skill, path.join(odd, "scripts"), { recursive: true });
      const none = spawnSync(process.execPath, [path.join(odd, "scripts/allow.cjs"), "turn"], { encoding: "utf8" });
      assert.deepEqual([none.status, none.stdout], [1, "none: the path of this folder holds a character that the shell or a permission rule could read as more than itself, so no line names checkturn.cjs and full checks take no turns\n"], `${folder}: a path of other characters than plain ones gets no line`);
      assert.equal(spawnSync(process.execPath, [path.join(odd, "scripts/allow.cjs"), "write", wt, "low"]).status, 0);
      assert.deepEqual(own(), [], `${folder}: and no rule`);
    }
  });

  test(`${name}: the protocol, the reviewer's file and the hub's steps name the line for the full check alone`, () => {
    const five = rule5(root), reviewer = text(root, "references/reviewer.md"), spec = text(root, "references/worker-spec.md");
    assert.match(five, /TURNS\. The full check, the commands of this rule that run the whole suite, takes turns with the other full checks on this machine\. Start it as one line, `<turn line>; <the full check>`, exactly so/);
    assert.match(five, /A single test file or a quick check takes no turn: run it as before\./);
    assert.match(five, /run the line with the longest time limit your tool gives one command, or in the background where your tool has that, and wait for its end\. When it was cut off before the check ended, run the whole line again/);
    assert.match(five, /If you started before this rule reached you, start your next full check this way\./);
    assert.match(spec, /`<turn line>` is the line that `node <this skill's folder>\/scripts\/allow\.cjs turn <hub>` prints, copied as it is, quotes included: `allow\.cjs write` allows exactly that string below `high`/);
    assert.match(reviewer, /## The full check\n(?:(?!## )[^\n]*\n)*[^\n]*When you run the item's full check, the commands of rule 5 of the protocol at the end of the task spec that run the whole suite, start it as that rule says: as the one line whose first part is `checkturn\.cjs`/);
    assert.match(reviewer, /A single test file or a quick check takes no turn\./);
    assert.match(text(root, "references/review.md"), /^A full check you run takes its turn among the full checks of this machine: reviewer\.md, "The full check"\.$/m);
    assert.match(text(root, "references/allow-list.md"), /\*\*The turn of a full check\.\*\* Below `high`, `write` allows a Claude Code worker one more line, the exact command `allow\.cjs turn <hub>` prints, with no wildcard/);
    assert.match(text(root, "SKILL.md"), /When it prints the `protocolFrom` in `state\.js`, and `protocol\.md` holds the line `allow\.cjs turn <hub>` prints now \(an update can move this skill's folder\), go on/);
  });
}

test("Stable names no turn and ships no script for one, until the feature is promoted", () => {
  const all = dir => fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => e.isDirectory() ? all(path.join(dir, e.name)) : [path.join(dir, e.name)]);
  const naming = root => all(path.join(ROOT, root, "skills/hub")).filter(f => /checkturn|<turn line>|"The full check"/.test(fs.readFileSync(f, "utf8")) || f.endsWith("checkturn.cjs")).map(f => path.relative(path.join(ROOT, root, "skills/hub"), f)).sort();
  const files = ["SKILL.md", "references/allow-list.md", "references/review.md", "references/reviewer.md", "references/worker-spec.md", "scripts/allow.cjs", "scripts/checkturn.cjs", "templates/sync.cjs"], copy = ["hubcopy", "owncopy", "turnline"].map(f => `scripts/${f}.cjs`); // those of own-copy lead to it
  assert.deepEqual(naming("canary/").filter(f => !copy.includes(f)), files);
  assert.deepEqual(naming(""), stableHas(FEATURE) ? files : []);
  // One folder for both channels: the packager gives the preview a cache folder of its own, and the places are not in it.
  assert.match(text("canary/", "scripts/checkturn.cjs"), /"vera-check-turns"/);
});

whileExperiment(FEATURE, "the experiment's patch changes those files alone, and the preview's guide says what it does", () => {
  const patch = fs.readFileSync(path.join(ROOT, "tools/canary", `${FEATURE}.patch`), "utf8");
  // Those above, and what the dashboard shows of a turn (canary-turn-shown.test.cjs): the page and its reference.
  assert.equal(patch.match(/^diff --git /gm).length, 10);
  assert.match(fs.readFileSync(path.join(ROOT, "canary/README.md"), "utf8"), /^`check-turns` lets the full checks of workers and reviewers take turns on one machine\./m);
});
