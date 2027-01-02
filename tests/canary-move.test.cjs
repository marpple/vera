"use strict";
// own-copy: a hub that runs from a copy of its own changes over to a newer version in its own session. `move.cjs` runs as a process between two made-up
// versions of the whole skill, with their own sync.cjs, a stand-in `orca` and every folder in one temp folder. A module loaded before the script ends it at
// a chosen step, or puts an answer or a message there at that step.
require("./git-env.cjs");
const { describe, test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createHash } = require("node:crypto");
const { execFile, execFileSync, spawn, spawnSync } = require("node:child_process");
const { copies } = require("./channel.cjs");
const { until, atEnd } = require("./helpers.cjs");
const { endOwn } = require("./own.cjs");
const { draw, cssRules } = require("./page.cjs");

const FEATURE = "own-copy", ROOT = path.join(__dirname, ".."), OLD = "0.1.0", NEW = "0.1.1", ID = "00000000-0000-4000-a000-00000000000";
const read = (...p) => fs.readFileSync(path.join(...p), "utf8"), maybe = file => fs.existsSync(file) ? read(file) : "";
const SYNCS = /^(live\.js|wakes\.json|sync\.(log|pid|port)|md(\/.*)?)(\.\d+\.tmp)?$/; // what a sync writes by itself
// Each step of move.cjs that changes the disk or starts a process, by name. At the step AT (its number, or its name) of ROLE, HOW says what happens: "kill" ends the process before it, the one of the swap with the call that waits for it, "after" right after it and "during" while the command it started runs, which is LATE ms late; at "sleep" it sleeps until SLEEPS is taken away, and the call that waited for it is gone. Before the step WHEN, DROP moves into its place.
const STEPS = `const fs = require("fs"), cp = require("child_process"), path = require("path"), { ROLE, AT, HOW = "kill", LABELS, WHEN, DROP, TO, SLEEPS, LATE, SLOW } = process.env, rename = fs.renameSync, begin = cp.spawn;
const script = path.basename(process.argv[1] || ""), wait = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
if (script === "sync.cjs" && SLOW && process.argv[2]) wait(Number(SLOW));
if (script === "move.cjs") {
  const role = process.argv.includes("--child") ? "swap" : "call", log = text => { const to = fs.openSync(LABELS, "a"); fs.writeSync(to, text); fs.closeSync(to); }, end = () => { for (const pid of [role === "swap" && process.ppid, process.pid]) if (pid) process.kill(pid, "SIGKILL"); }; let n = 0, hit = false;
  const step = label => {
    n++; if (LABELS) log([role, n, label].join(" ") + "\\n"); if (WHEN === label && fs.existsSync(DROP)) rename(DROP, TO);
    if (hit || role !== ROLE || label !== AT && n !== Number(AT)) return;
    hit = true; if (HOW === "kill") end(); if (HOW === "sleep") { if (role === "swap") process.kill(process.ppid, "SIGKILL"); fs.writeFileSync(SLEEPS, ""); for (const from = Date.now(); fs.existsSync(SLEEPS); wait(50)) if (Date.now() - from > 300000) process.exit(1); } return HOW;
  };
  for (const name of ["renameSync", "rmSync"]) { const real = fs[name]; fs[name] = (...a) => { step(name + " " + path.basename(a[name === "renameSync" ? 1 : 0])); return real(...a); }; }
  for (const name of ["spawn", "spawnSync"]) { const real = cp[name]; cp[name] = (cmd, args, ...o) => {
    const how = step([path.basename(cmd), ...args.map(x => path.basename(x))].join(" ")); if (how === "during") { begin(cmd, args, { stdio: "ignore", env: { ...process.env, SLOW: LATE || "" } }); end(); }
    const r = real(cmd, args, ...o); if (how === "after") end(); return r;
  }; }
}`;

// What stays ends by itself after five minutes, also when the test was killed.
const STAYS = "setTimeout(() => process.exit(0), 300000)";
const SILENT = `{ fs.writeFileSync(PID, String(process.pid)); ${STAYS}; process.on("SIGTERM", () => { fs.unlinkSync(PID); process.exit(0); }); return; }`, HANGS = `{ fs.writeFileSync(PID, String(process.pid)); ${STAYS}; process.on("SIGTERM", () => {}); return; }`, NAMELESS = `{ ${STAYS}; return; }`,
  ENDS = "{ const real = fs.renameSync; fs.renameSync = (a, b) => { real(a, b); if (/live\\.js$/.test(b)) { const at = Date.now(); while (Date.now() - at < 200); process.exit(1); } }; }"; // right after it wrote live.js, and not by a clock that a busy computer stretches
// A session that had the hub and lost it takes it back from nobody: that stands before the line that would.
const LOST = /If another session took this hub over from you, run nothing of this and leave this hub alone[^`]*Only when the developer's last message asks you to resume this hub here, (first )?run `orca orchestration run-use/;
const fnv = text => { let h = 0x811c9dc5; for (const c of text) h = Math.imul(h ^ c.charCodeAt(0), 0x01000193); return (h >>> 0).toString(16).padStart(8, "0"); };

// A computer whose client holds both versions, and a hub that runs from its copy of OLD with its sync. `differ`: the newer one has another protocol, page, template and allow.cjs.
// `night`: the hub folder. `old`: what the file "mood" says is how the sync of OLD then is: "silent" starts and writes nothing, "deaf" does not end, "dead" neither ends nor writes.
async function world(t, root, { differ = true, state = {}, versions = [NEW], night = "night", old = false, soon = false, env: more = {} } = {}) {
  const top = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "vera-move-"))), at = (...p) => path.join(top, ...p), plugin = root ? "vera-canary" : "vera";
  const hub = at("user/orca/workspaces/app", root ? "_hub-canary" : "_hub", night), bin = at("bin"), calls = at("calls"), repo = at("ws/app/main");
  const put = (file, text, mode) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text, { mode }); }, edit = (file, fn) => fs.writeFileSync(file, fn(read(file)));
  const skill = v => at("home/plugins/cache/mco", plugin, v, "skills/hub"), copy = v => at("copies", plugin, v, "hub");
  for (const v of [OLD, ...versions]) {
    fs.cpSync(path.join(ROOT, root, "skills/hub"), skill(v), { recursive: true }), put(path.join(skill(v), "../../.claude-plugin/plugin.json"), "{}"), fs.writeFileSync(path.join(skill(v), "VERSION"), `${v}\n`);
    edit(path.join(skill(v), "templates/sync.cjs"), s => s.replace(/^const OWN_VERSION = ".*";$/m, `const OWN_VERSION = "${v}";`));
    if (v === OLD && soon) edit(path.join(skill(v), "scripts/move.cjs"), s => s.replace("by = from + MS", `by = from + (v === "${NEW}" ? 1500 : MS)`)); // gives up on a new sync soon, and on the old one as late as ever
    if (v === OLD && old) edit(path.join(skill(v), "templates/sync.cjs"), s => s.replace("if (require.main !== module) {", `const mood = () => { try { return fs.readFileSync(${JSON.stringify(at("mood"))}, "utf8"); } catch { return ""; } };\nif (require.main === module && !process.argv[2] && mood() === "silent") ${SILENT}\n$&`)
      .replace("const stop = () => {", `$& if (/^dea/.test(mood())) { ${STAYS}; return; }`).replace("const cycleOnce = async () => {", `$& if (mood() === "dead") await new Promise(() => ${STAYS});`));
    if (v === OLD || !differ) continue;
    edit(path.join(skill(v), "references/worker-spec.md"), s => s.replace(/^## protocol\.md.*$/m, `$&\n\nA new rule of ${v}.`)), edit(path.join(skill(v), "templates/dashboard.html"), s => s.replace("<script>", `<script>\n// ${v}`));
    for (const f of ["scripts/allow.cjs", "templates/walkcheck.cjs"]) fs.appendFileSync(path.join(skill(v), f), `\n// ${v}\n`);
    fs.writeFileSync(path.join(skill(v), "templates/added.js"), v);
  }
  for (const f of ["known_marketplaces.json", "installed_plugins.json"]) put(at("home/plugins", f), "{}");
  // Its ps lists the processes of this test alone, so that a fault in the script ends no other one of this computer. From the call that `taken` counts on, run-current names another Run, and the hub folder is kept as it was at the first of these calls.
  put(at("steps.cjs"), STEPS), put(path.join(bin, "orca"), `#!/bin/sh\necho "$*" >> "${calls}"\nif [ "$2" = run-current ] && [ -f "${bin}/taken" ] && [ "$(grep -c run-current "${calls}")" -ge "$(cat "${bin}/taken")" ]; then\n[ -d "${at("then")}" ] || cp -R "${hub}" "${at("then")}"\necho '{"result":{"runId":"run_2"}}'; exit 0\nfi\n[ "$2" = run-use ] && echo '{"result":{"runId":"'"$4"'"}}' > "${bin}/run-current.json"\n[ -f "${bin}/$2.json" ] && cat "${bin}/$2.json" || echo '{}'\n`, 0o755);
  put(path.join(bin, "ps"), `#!/bin/sh\n[ "$1" = -A ] || exec /bin/ps "$@"\n/bin/ps "$@" | grep -aF -- "${top}"\n`, 0o755), put(path.join(bin, "run-current.json"), '{"result":{"runId":"run_1"}}'), put(path.join(bin, "run-show.json"), '{"result":{"run":{"id":"run_1","coordinator_handle":"term_1"}}}'), put(path.join(repo, "a"), "");
  const env = { PATH: `${bin}:${path.dirname(process.execPath)}:/usr/bin:/bin`, HOME: at("user"), CLAUDE_CONFIG_DIR: at("home"), VERA_SKILLS_DIR: at("copies"), VERA_CACHE_DIR: at("cache"), VERA_TEST_PID: String(process.pid), VERA_UPDATE_CHECK: "0", VERA_TALK: "0",
    VERA_CYCLE_MS: "50", VERA_LOST_MS: "1e12", VERA_MOVE_MS: "15000", ORCA_TERMINAL_HANDLE: "term_1", ...more };
  const node = (args, more = {}) => new Promise(done => execFile(process.execPath, args, { cwd: repo, env: { ...env, ...(Object.keys(more).length && { NODE_OPTIONS: `--require=${at("steps.cjs")}` }), ...more }, encoding: "utf8" },
    (e, out, err) => done({ code: e ? e.code ?? e.signal : 0, out: out.trim(), err, word: out.split(":")[0] })));
  const ps = () => execFileSync("ps", ["-A", "-o", "pid=,command="], { encoding: "utf8", maxBuffer: 1 << 26 }).split("\n").filter(l => l.includes(top)), pidOf = l => Number(l.trim().split(" ")[0]);
  const end = (...only) => { const at = Date.now(); return endOwn(ps().map(pidOf).filter(pid => !only.length || only.includes(pid)).map(pid => ({ pid, at, words: top }))); }; // all of this test, or those named
  const sync = (...args) => node([path.join(hub, "sync.cjs"), ...args]), syncs = () => ps().filter(l => l.trimEnd().endsWith(path.join(hub, "sync.cjs"))).map(pidOf); // every loop of this hub's sync
  atEnd(t, async () => {
    await until("the end of every process of the test", () => { end(); return !ps().length; });
    spawnSync("chmod", ["-R", "u+w", top]), fs.rmSync(top, { recursive: true, force: true, maxRetries: 5 });
  });
  const live = () => { try { const s = read(hub, "live.js"); return JSON.parse(s.slice(s.indexOf("{"), s.lastIndexOf("}") + 1)); } catch { return {}; } };
  const run = (v, script, ...args) => node([path.join(copy(v), "scripts", script), ...args]), move = async (...args) => { if (args[0] === "--swap") await reads(); return run(OLD, "move.cjs", hub, ...args); }, templates = v => fs.readdirSync(path.join(copy(v), "templates")).filter(f => f !== "state.js");
  // What the hub does between `read:` and the swap: the parts of the newer text after the first one.
  const reads = async () => { for (let k = 2, r; k < 9 && /"step":"read"/.test(maybe(path.join(hub, "move.json"))); k++) if (r = await run(OLD, "move.cjs", hub, "--read", String(k)), r.word !== "read" || r.out.endsWith("--swap")) return; };
  const S = { v: 2, hashForm: 2, closed: false, runId: "run_1", lastMsgId: "", autonomy: "low", hubWorktree: repo, lanes: [], workers: [], decisions: [], needs: [], log: ['a word on skill: "none"'], ...state };
  const write = (v, more = {}) => put(path.join(hub, "state.js"), `/* skill: "a comment" */\nwindow.HUB_STATE = ${JSON.stringify({ ...S, ...(v && { skill: copy(v) }), ...more }, null, 1)};\n`);
  const named = () => path.basename(path.dirname(JSON.parse(read(hub, "state.js").match(/^ "skill": (".*")/m)[1])));
  spawnSync("git", ["init", "-q", repo]), await node([path.join(skill(OLD), "scripts/owncopy.cjs"), skill(OLD)]);
  const hash = (await run(OLD, "protocolhash.cjs")).out, said = await run(OLD, "allow.cjs", "turn", hub), turn = said.code ? "" : said.out; // none: the hub leaves that part out (references/worker-spec.md)
  const sh = line => new Promise(done => execFile("/bin/sh", ["-c", line], { cwd: repo, env, encoding: "utf8" }, (e, out) => done({ out: out.trim(), word: out.split(":")[0] })));
  const w = { at, hub, sh, ps, end, put, edit, skill, copy, hash, node, sync, syncs, live, run, move, write, named, calls: () => maybe(calls), record: () => JSON.parse(maybe(path.join(hub, "move.json")) || null),
    with: async (more, ...args) => { if (args[0] === "--swap") await reads(); return node([path.join(copy(OLD), "scripts/move.cjs"), hub, ...args], more); },
    // The hub's own session as Orca lists it: its turn is over since long ago, but for `more`; null: none. And the notices of the sync to change over, and how often it looked at Orca.
    session: (more = {}) => put(path.join(bin, "ps.json"), JSON.stringify({ result: { worktrees: [{ path: repo, agents: more ? [{ address: "term_1", paneKey: "tab:1", hasLivePty: true, state: "done", stateStartedAt: 1000, updatedAt: 1000, prompt: "go", lastAssistantMessage: "ok", ...more, mainAgent: { state: "done", stateStartedAt: 1000, outcome: "success", ...more.mainAgent } }] : [] }] } })),
    notices: () => maybe(calls).split("\n").filter(l => l.includes("--subject hub: newer version ")), looks: () => maybe(calls).split("\n").filter(l => l.startsWith("worktree ps")).length,
    // What the hub folder holds, by file, but for what a sync writes.
    held: (dir = hub) => Object.fromEntries(fs.readdirSync(dir, { recursive: true }).filter(f => !SYNCS.test(f) && fs.statSync(path.join(dir, f)).isFile()).sort().map(f => [f, createHash("sha256").update(fs.readFileSync(path.join(dir, f))).digest("hex")])),
    answer: (n, kind, ref, more = {}) => [path.join(hub, "answers", `${ID}${n}.json`), JSON.stringify({ id: ID + n, at: Date.now(), action: "answer", kind, ref, ...more })],
    takes: () => node([path.join(copy(named()), "scripts/move.cjs"), hub], { VERA_GONE_MS: "1" }), // a call for which the work of another one is long gone
    alive: pid => ps().some(l => l.trim().startsWith(`${pid} `)),
    cut: more => put(path.join(hub, "move.json"), JSON.stringify({ from: copy(OLD), to: copy(NEW), step: "swap", run: "run_1", term: "term_1", at: 1, ...more })),
    rest: () => Object.fromEntries(Object.entries(w.held()).filter(([f]) => !/^move\.(json$|read\/)/.test(f))), // all of it but the record and the marks
    // The hub as it was before: the templates, the records and the sync of OLD.
    begin: async () => {
      if (fs.existsSync(path.join(hub, "sync.cjs"))) await sync("--stop");
      fs.rmSync(hub, { recursive: true, force: true }), fs.mkdirSync(hub, { recursive: true });
      for (const f of templates(OLD)) fs.copyFileSync(path.join(copy(OLD), "templates", f), path.join(hub, f));
      write(OLD, { protocolFrom: hash }), put(path.join(hub, "spec.md"), "- G1. A goal.\n"), put(path.join(hub, "protocol.md"), `rules\n${turn}\n`);
      await sync("--start");
    },
    // state.js, the templates and the one sync are all of version v.
    fits: async (v, why) => {
      assert.equal(named(), v, why);
      for (const f of templates(v)) assert.ok(fs.readFileSync(path.join(hub, f)).equals(fs.readFileSync(path.join(copy(v), "templates", f))), `${why}: ${f} is the one of ${v}`);
      assert.equal(fs.existsSync(path.join(hub, "added.js")), templates(v).includes("added.js"), `${why}: added.js`);
      await until(`${why}: the sync of ${v} to write live.js`, () => live().syncVersion === v && Date.parse(live().at) > Date.now() - 2000);
      assert.deepEqual(syncs(), [Number(read(hub, "sync.pid"))], `${why}: one sync runs`);
    } };
  await w.begin();
  return w;
}

for (const { name, root } of copies(FEATURE)) describe(`${name}: a change-over`, { concurrency: 3 }, () => {
  test("a hub changes over in its session: it reads first, then the swap, and only then the protocol and the allow lists", async t => {
    const w = await world(t, root), before = w.held(), old = w.syncs(), first = await w.move("--to", NEW);
    assert.equal(first.word, "read", first.out + first.err);
    assert.ok(first.out.includes(`${w.copy(NEW)}/SKILL.md`) && first.out.endsWith(`then: node ${w.copy(OLD)}/scripts/move.cjs ${w.hub} --read 2`), first.out.slice(-300));
    assert.match(first.out, /^changed: references\/worker-spec\.md, scripts\/allow\.cjs, templates\/added\.js, templates\/dashboard\.html, templates\/sync\.cjs, templates\/walkcheck\.cjs$/m);
    assert.ok(w.record() && w.syncs().join() === old.join(), "the old sync runs while the hub reads"), assert.deepEqual(w.rest(), before, "nothing but the record and the mark is written before the swap");
    const { from, to, step, run, term } = w.record();
    assert.deepEqual({ from, to, step, run, term }, { from: w.copy(OLD), to: w.copy(NEW), step: "read", run: "run_1", term: "term_1" });
    const swap = await w.move("--swap");
    assert.equal(swap.word, "left", swap.out + swap.err);
    assert.ok(/^- Protocol/m.test(swap.out) && /^- Allow list/m.test(swap.out) && swap.out.includes(w.copy(NEW)) && swap.out.endsWith(`then: node ${w.copy(NEW)}/scripts/move.cjs ${w.hub} --done`), swap.out);
    await w.fits(NEW, "after the swap");
    for (const [key, page] of [["pageHash", "dashboard.html"], ["walkHash", "walkthrough.html"]]) assert.equal(w.live()[key], fnv(read(w.hub, page).match(/<script>([\s\S]*?)<\/script>/)[1]), `${page}: what an open one compares with its own`);
    assert.ok(!w.syncs().includes(old[0]));
    const early = await w.run(NEW, "move.cjs", w.hub, "--done");
    assert.ok(early.word === "left" && /^- Protocol/m.test(early.out) && !/^- Allow list/m.test(early.out), `the protocol is looked at, not taken on trust: ${early.out}`);
    w.write(NEW, { protocolFrom: (await w.run(NEW, "protocolhash.cjs")).out });
    const done = await w.run(NEW, "move.cjs", w.hub, "--done");
    assert.match(done.out, new RegExp(`^done: this hub runs Vera( Canary)? ${NEW.replaceAll(".", "\\.")} now`), done.out + done.err), assert.deepEqual([w.record(), fs.existsSync(path.join(w.hub, "move.read"))], [null, false]);
    assert.equal((await w.run(NEW, "move.cjs", w.hub, "--to", NEW)).word, "none", "a second press finds nothing to do");
    assert.match((await w.run(NEW, "statecheck.cjs", w.hub)).out, /^ok/m);
    assert.ok(fs.existsSync(w.copy(OLD)), "the old copy stays until the close");
  });

  const asks = { decisions: [{ id: "Q1", status: "open", text: "Which?", options: ["a", "b"] }] };
  test("the swap waits until the whole newer text was printed since the last `read:`, also when the hub read it before", async t => {
    const w = await world(t, root, { state: asks }), text = read(w.skill(NEW), "SKILL.md"), call = (...args) => w.run(OLD, "move.cjs", w.hub, ...args), part = r => r.out.slice(r.out.indexOf("\n\n") + 2, r.out.lastIndexOf("\n\nthen: ")), last = r => r.out.split("\n").at(-1).replace(/^then: .*move\.cjs \S+ /, "");
    for (const go of ["the first", "the second"]) {
      const all = [await call()];
      for (let k = 0; k < 9 && last(all.at(-1)).startsWith("--read"); k++) {
        const early = await call("--swap");
        assert.deepEqual([early.word, last(early)], ["read", last(all.at(-1)) === `--read ${all.length + 1}` && early.out.length < 30000 ? last(early) : "the next part"], go), assert.equal(w.record().step, "read", "nothing is swapped"), assert.equal(w.named(), OLD);
        all.push(early);
      }
      assert.ok(all.length > 1 && all.every(r => r.word === "read" && r.out.length < 30000), "each part is shown whole by a client"), assert.equal(all.map(part).join(""), text, `${go}: word for word`);
      assert.match(all[0].out, /^read: .*also when you read (it|this file) before/, go);
      if (go === "the second") break;
      w.put(...w.answer(1, "decision", "Q1", { option: "a" }));
      const later = await call("--swap");
      assert.ok(later.word === "later" && later.out.includes(`Read ${w.copy(OLD)}/SKILL.md whole again`), later.out), fs.rmSync(w.answer(1)[0]);
    }
    assert.deepEqual([(await call("--read", "9")).word, (await call("--swap")).word], ["read", "left"]), await w.fits(NEW, "after the reading");
  });

  test("where only the version differs the swap is the end of it, and no worker gets a message", async t => {
    const w = await world(t, root, { differ: false }), rules = read(w.hub, "protocol.md");
    assert.equal((await w.move()).word, "read");
    const swap = await w.move("--swap");
    assert.ok(swap.word === "done" && w.record() === null, swap.out + swap.err), await w.fits(NEW, "only the version");
    assert.equal(read(w.hub, "protocol.md"), rules), assert.doesNotMatch(w.calls(), / send /);
  });

  // Killed before every step that changes something, or asleep there until another call took the work over: in the first call, in the process of the swap, in the call that waits for it, and in one that takes a cut-off swap back.
  for (const [HOW, where, call, ROLE, least, all] of [["kill", "in the first call", "", "call", 4, "left"], ["kill", "in the middle of the swap", "--swap", "swap", 10, "back,left"], ["sleep", "in the middle of the swap", "--swap", "swap", 10, "back,left"], ["kill", "in the call that waits for the swap", "--swap", "call", 4, "left"], ["kill", "while it is taken back", "cut", "call", 10, "back"], ["sleep", "while it is taken back", "cut", "call", 10, "back"]]) test(`${HOW === "kill" ? "killed" : "asleep"} at any step ${where}, the next one finishes the change-over or takes it back`, async t => {
    const w = await world(t, root), ends = new Set(), bad = [], SLEEPS = w.at("sleeps"), go = async more => {
      if (call) await w.move();
      if (call === "cut") await w.with({ ROLE: "swap", AT: "node sync.cjs --start" }, "--swap"); // the files are new, and no sync runs
      return w.with({ VERA_MOVE_MS: "10000", ...more }, ...[call].filter(c => c === "--swap"));
    };
    await go({ LABELS: w.at("labels") });
    const alike = fs.readdirSync(path.join(w.skill(NEW), "templates")).filter(f => f !== "added.js" && f !== "dashboard.html"); // laid one by one in the same way: two stand for all
    const steps = [...maybe(w.at("labels")).matchAll(/^(\w+) (\d+) \S+ ?(.*)$/gm)].filter(([label, role, , file]) => role === ROLE && !(label.includes(" renameSync ") && alike.includes(file)));
    assert.ok(steps.length >= least, `${steps.length} steps`);
    for (const [label, , AT] of steps) try {
      await w.begin();
      const ran = go({ ROLE, AT, HOW, SLEEPS });
      if (HOW === "sleep") await until("it to sleep", () => fs.existsSync(SLEEPS)); else await ran;
      const { pid } = w.record() || {};
      let r = await (HOW === "sleep" ? w.takes() : w.run(w.named(), "move.cjs", w.hub)); // what the hub runs next, in the folder that state.js names
      fs.rmSync(SLEEPS, { force: true }), await ran, await until("the process that slept to end", () => !w.alive(pid));
      if (r.word === "read") await w.fits(OLD, label), r = await w.move("--swap");
      // Taken back and written down, but not said: the next call says so, and that the old text is to be read again. Only the developer's yes goes there once more.
      if (w.record()?.step === "failed" && r.word === "none") assert.ok(r.out.includes(" failed.") && r.out.includes(`Read ${w.copy(OLD)}/SKILL.md whole again`), r.out), r.word = "back";
      assert.ok(["left", "back"].includes(r.word), r.out + r.err), ends.add(r.word);
      await w.fits(r.word === "left" ? NEW : OLD, r.word);
      assert.deepEqual(Object.keys(w.held()).filter(f => f.endsWith(".tmp")), [], "half a file stays");
    } catch (e) { bad.push(`${label}: ${e.message.split("\n")[0]}`), fs.rmSync(SLEEPS, { force: true }); }
    assert.deepEqual(bad, []), assert.equal([...ends].sort().join(), all);
  });

  for (const [what, wrong] of Object.entries({ "does not start": "process.exit(1);", "writes no live.js": SILENT, "writes nothing and does not end at SIGTERM": HANGS, "never takes sync.pid": NAMELESS, "ends at once": ENDS }))
    test(`a new sync that ${what} leaves the old templates and the old sync, and after two failures the hub moves to a new tab`, async t => {
      const w = await world(t, root, { soon: what.startsWith("writes") }), before = w.held();
      w.edit(path.join(w.skill(NEW), "templates/sync.cjs"), s => s.replace("if (require.main !== module) {", `if (require.main === module && !process.argv[2]) ${wrong}\n$&`));
      for (const n of [1, 2]) {
        assert.equal((await w.move("--to", NEW)).word, "read");
        const r = await w.with({ VERA_STOP_MS: "1000", ...(what === "ends at once" && { VERA_MOVE_MS: "60000" }) }, "--swap");
        assert.match(r.out, new RegExp(`^back: .*${NEW}.*`), r.out + r.err), assert.ok(r.out.includes(`${w.copy(OLD)}/SKILL.md`), "its text is read again");
        assert.deepEqual(w.rest(), before, "byte for byte"), assert.equal(w.record().failed, n), await w.fits(OLD, what); // its one sync is the old one: nothing of the new one is left
      }
      assert.equal((await w.move("--to", NEW)).word, "tab"), assert.equal((await w.move()).word, "none", "without the developer's word no new session is opened");
    });

  test("where the old sync does not run again either, that is said, and the next call tries once more", async t => {
    const w = await world(t, root, { old: true }), before = w.held(), swap = () => w.with({ VERA_MOVE_MS: "1500" }, "--swap");
    w.edit(path.join(w.skill(NEW), "templates/sync.cjs"), s => s.replace("if (require.main !== module) {", "if (require.main === module && !process.argv[2]) process.exit(1);\n$&"));
    assert.equal((await w.move()).word, "read"), w.put(w.at("mood"), "silent");
    for (const n of [1, 2]) {
      const r = await swap();
      assert.match(r.out, /^no sync: .*wrote no live\.js/, `${n}: ${r.out}${r.err}`), assert.equal(r.out.includes(`${w.copy(OLD)}/SKILL.md whole again`), n === 1, r.out), assert.ok(r.out.includes(`node ${w.copy(OLD)}/scripts/move.cjs ${w.hub}`), r.out);
      assert.deepEqual(w.rest(), before, "byte for byte"), assert.equal(w.record().failed, 1, "one failure, however often it tries");
      const trim = await w.run(OLD, "trimlog.cjs", w.hub);
      assert.ok(trim.code === 0 && /was cut off/.test(trim.out), "the hub works on, and is told: " + trim.out);
    }
    fs.rmSync(w.at("mood"));
    const r = await w.move();
    assert.match(r.out, /^back: .*runs again/, r.out + r.err), await w.fits(OLD, "in the end"), assert.deepEqual([w.record().step, w.record().failed], ["failed", 1]);
  });

  test("an old sync that does not end before the swap is left alone, and nothing is swapped", async t => {
    const w = await world(t, root, { old: true }), before = w.held(), [pid] = w.syncs(), swap = async () => { assert.equal((await w.move("--to", NEW)).word, "read"); return w.with({ VERA_MOVE_MS: "1500", VERA_STOP_MS: "300" }, "--swap"); };
    w.put(w.at("mood"), "deaf");
    const works = await swap();
    assert.match(works.out, /^back: .*the old sync did not end/, works.out + works.err), assert.deepEqual([w.syncs(), w.rest()], [[pid], before], "it works on");
    w.put(w.at("mood"), "dead");
    const hangs = await swap();
    assert.match(hangs.out, new RegExp(`^no sync: .*${pid}`), hangs.out + hangs.err), assert.deepEqual([w.syncs(), w.rest()], [[pid], before], "no process is ended that the swap did not start");
    assert.equal(w.end(pid).length, 1), fs.rmSync(w.at("mood"));
    assert.equal((await w.move()).word, "back"), await w.fits(OLD, "once it is gone");
  });

  test("whose a process is, by its whole command line", async t => {
    const w = await world(t, root), node = process.execPath, sync = `${w.hub}/sync.cjs`, move = `${w.copy(OLD)}/scripts/move.cjs`, spaced = w.at("my tools/node");
    fs.mkdirSync(w.at("my tools")), fs.symlinkSync(node, spaced);
    for (const name of ["night 2", "night-2"]) w.put(path.join(w.hub, "..", name, "sync.cjs"), "");
    const rows = [[`${node} ${sync}`, "sync"], [`node ${sync} --start`, "start"], [`${spaced} ${sync}`, "sync"], [`${spaced} ${sync} --stop`, "stop"], [`${node} ${move} ${w.hub}`, "move"], [`${spaced} ${move} ${w.hub} --child`, "move"], [`node ${move} ${w.hub} --to ${NEW}`, "move"], [`node ${move} ${w.hub} --drop`, "move"],
      // another program, another hub, and a command that does nothing to the sync
      [`/usr/bin/tail -n 9 ${sync}`, ""], [`vim ${sync}`, ""], [`claude Look at ${sync}`, ""], [`${node} /x/editor.js ${sync}`, ""], [`${node} -e 1 ${sync}`, ""], [`/usr/bin/tail -n 9 ${move} ${w.hub}`, ""], [`${node} ${sync} --wait --now`, ""],
      ...[" 2", "-2"].flatMap(x => [[`${node} ${w.hub}${x}/sync.cjs`, ""], [`${node} ${move} ${w.hub}${x} --swap`, ""]]),
      // it cannot be told
      [`${node} ${sync} --other`, "sync?"], [`/gone/node ${sync}`, "sync?"], [`${node} ${move} ${w.hub} --other`, "move?"], [`node ${move} night`, "move?"], [`${node} ${w.at("other/scripts/move.cjs")} ${w.hub}`, "move?"]];
    const long = `/usr/local/bin/claude ${"read this ".repeat(5000)}${sync}`; // the prompt of an agent session
    const r = await w.node(["-e", `const fs = require("fs"), stat = fs.statSync; let asked = 0; fs.statSync = (...a) => { asked++; return stat(...a); }; const { whose } = require(${JSON.stringify(w.copy(OLD) + "/scripts/hubcopy.cjs")}); console.log(JSON.stringify([JSON.parse(process.argv[1]).map(text => whose(text, process.argv[2])), asked]))`, JSON.stringify([...rows.map(([text]) => text), long]), w.hub]);
    const [kinds, asked] = JSON.parse(r.out || "[[]]");
    assert.deepEqual(kinds.slice(0, -1).map((kind, k) => [rows[k][0], kind]), rows, r.err), assert.equal(kinds.at(-1), ""), assert.ok(asked <= 2 * rows.length, `the disk is asked ${asked} times`);
  });

  test("a process is ended only when it is a sync of this hub that began after the swap did, or works on the swap itself", async t => {
    const w = await world(t, root, { old: true }), sync = path.join(w.hub, "sync.cjs"), gone = w.at("gone/node"), still = ["-e", STAYS];
    const others = [["/usr/bin/perl", "-e", "sleep 300", sync], [process.execPath, ...still, sync], [process.execPath, ...still, `${w.hub}-2/sync.cjs`], [process.execPath, ...still, `${w.copy(OLD)}/scripts/move.cjs`, `${w.hub} 2`]].map(([cmd, ...args]) => spawn(cmd, args, { stdio: "ignore" }).pid), listed = (await w.sh("ps -A -ww -o pid=,command=")).out.split("\n");
    assert.ok(listed.length >= others.length && listed.every(l => l.includes(w.at())), "no process but those of this test can be reached, whatever a fault loosens");
    for (const pid of others) {
      w.cut({ pid, since: 1 });
      const r = await w.takes();
      assert.equal(r.word, "back", r.out), assert.doesNotMatch(r.out, /cannot be told/), assert.deepEqual(others.filter(p => !w.alive(p)), [], "another program, and another hub");
    }
    // Its Node is no longer there: nobody can tell, so it is left alone, and named, however long the reason is. One that ended meanwhile is not named: here --stop ends it, by sync.pid.
    const named = [];
    for (const own of [false, true]) {
      w.put(sync, STAYS), fs.mkdirSync(path.dirname(gone), { recursive: true }), fs.symlinkSync(process.execPath, gone);
      const kid = spawn(gone, [sync], { stdio: "ignore" }), { pid } = kid;
      await until("it to run", () => w.ps().some(l => l.includes(gone))), fs.rmSync(gone), w.cut({ since: 1, why: own ? "a reason" : "a long reason ".repeat(50) });
      if (own) w.put(path.join(w.hub, "sync.pid"), String(pid));
      const r = await w.move();
      assert.equal(r.word, "back", r.out), named.push({ own, lives: w.alive(pid), named: new RegExp(`cannot be told.* ${pid}\\b`).test(r.out) });
      if (!own) kid.kill("SIGKILL");
    }
    assert.deepEqual(named, [{ own: false, lives: true, named: true }, { own: true, lives: false, named: false }]);
    // A call that began after the record was written got the pid of the one that wrote it.
    const SLEEPS = w.at("sleeps"), later = w.with({ ROLE: "call", AT: "orca orchestration run-current --json", HOW: "sleep", SLEEPS });
    await until("it to sleep", () => fs.existsSync(SLEEPS)), w.cut({ pid: Number(w.ps().find(l => l.trimEnd().endsWith(`move.cjs ${w.hub}`)).trim().split(" ")[0]) });
    assert.equal((await w.takes()).word, "back"), fs.rmSync(SLEEPS), assert.ok((await later).word, "it was not ended");
    const now = Number(read(sync, "../sync.pid"));
    w.put(w.at("mood"), "deaf"), w.cut({ pid: now, since: Date.now() + 2000 });
    assert.equal((await w.with({ VERA_STOP_MS: "300", VERA_GONE_MS: "1" })).word, "back"), assert.ok(w.alive(now) && Number(read(sync, "../sync.pid")) === now, "one that ran before the swap");
  });

  test("what the process of the swap cannot tell is said by the call that waits for it", async t => {
    const w = await world(t, root), gone = w.at("gone/node"), G = JSON.stringify(gone);
    fs.mkdirSync(path.dirname(gone)); // the new sync leaves a process whose Node is gone, and ends
    w.edit(path.join(w.skill(NEW), "templates/sync.cjs"), s => s.replace("if (require.main !== module) {", `if (require.main === module && !process.argv[2]) { if (process.env.LEFT) { ${STAYS}; return; } fs.symlinkSync(process.execPath, ${G}); require("child_process").spawn(${G}, [__filename], { detached: true, stdio: "ignore", env: { ...process.env, LEFT: "1" } }); setTimeout(() => { fs.rmSync(${G}); process.exit(1); }, 500); return; }\n$&`));
    assert.equal((await w.move()).word, "read");
    const r = await w.move("--swap"), pid = Number(w.ps().find(l => l.includes(gone))?.trim().split(" ")[0]);
    assert.ok(pid && r.word === "back" && new RegExp(`^It cannot be told.* ${pid}\\b`, "m").test(r.out), r.out);
  });

  for (const [what, wrong, HOW, night, long = 0] of [["does not end at SIGTERM", HANGS, "after"], ["never takes sync.pid", NAMELESS, "during"], ["never takes sync.pid, in a folder whose name holds a letter outside ASCII,", NAMELESS, "during", "noche-ñ"], ["never takes sync.pid, beside more command lines than a pipe holds by default,", NAMELESS, "during", "night", 5]]) test(`a swap that is killed while it starts a sync that ${what} leaves nothing of it`, async t => {
    const w = await world(t, root, { night });
    for (let k = 0; k < long; k++) spawn(process.execPath, ["-e", STAYS, w.at("x".repeat(300000))], { stdio: "ignore" });
    w.edit(path.join(w.skill(NEW), "templates/sync.cjs"), s => s.replace("if (require.main !== module) {", `if (require.main === module && !process.argv[2]) ${wrong}\n$&`));
    assert.equal((await w.move()).word, "read"), await w.with({ ROLE: "swap", AT: "node sync.cjs --start", HOW }, "--swap"), await until("the new sync to start", () => w.syncs().length);
    const r = await w.move();
    assert.equal(r.word, "back", r.out + r.err), await w.fits(OLD, what);
  });

  test("a command that a killed swap, or a killed call that took one back, left behind does nothing to the sync that runs then", async t => {
    const w = await world(t, root);
    for (const [ROLE, AT] of ["swap", "call"].flatMap(role => ["node sync.cjs --stop", "node sync.cjs --start"].map(at => [role, at]))) {
      await w.begin(), assert.equal((await w.move()).word, "read");
      if (ROLE === "call") w.cut();
      await w.with({ ROLE, AT, HOW: "during", LATE: "4000" }, ...(ROLE === "swap" ? ["--swap"] : []));
      const r = await w.move();
      assert.equal(r.word, "back", r.out + r.err), await until(`the end of ${AT}`, () => !w.ps().some(l => /sync\.cjs --st\w+$/.test(l.trimEnd()))), await w.fits(OLD, `${ROLE}: ${AT}`);
    }
  });

  test("two calls that take the same swap back at once leave one sync, and say so", async t => {
    const w = await world(t, root), SLEEPS = w.at("sleeps"), old = w.syncs();
    w.cut();
    const first = w.with({ ROLE: "call", AT: "node sync.cjs --stop", HOW: "sleep", SLEEPS });
    await until("the first to sleep", () => fs.existsSync(SLEEPS)), w.cut();
    const second = w.with({ VERA_MOVE_MS: "60000" }); // it looks for two seconds whether its sync stays
    await until("the sync that the second starts", () => w.syncs().some(pid => pid !== old[0]) && w.live().syncVersion === OLD), fs.rmSync(SLEEPS);
    for (const r of [await first, await second]) assert.match(r.out, /^(back: |wait: .*do nothing for this hub .*Run this again: node )/, r.err);
    assert.match((await second).out, /its sync runs again/), await w.fits(OLD, "both"), assert.deepEqual([w.record().step, w.record().failed], ["failed", 1]);
  });

  test("where ps does not show the process that slept, it does nothing more once it wakes up", async t => {
    const w = await world(t, root), SLEEPS = w.at("sleeps");
    w.put(w.at("bin/ps"), '#!/bin/sh\n[ "$1" = -A ] || exec /bin/ps "$@"\n', 0o755);
    for (const AT of ["orca orchestration run-current --json", "node sync.cjs --busy", "node sync.cjs --stop"]) {
      await w.begin(), assert.equal((await w.move()).word, "read");
      w.with({ ROLE: "swap", AT, HOW: "sleep", SLEEPS }, "--swap"), await until("it to sleep", () => fs.existsSync(SLEEPS));
      const { pid } = w.record();
      assert.equal((await w.takes()).word, "back", AT);
      const said = w.record(), ran = w.syncs();
      fs.rmSync(SLEEPS), await until("its end", () => !w.alive(pid));
      assert.deepEqual(w.record(), said, AT), await w.fits(OLD, AT), assert.equal(w.syncs().join() === ran.join(), !AT.endsWith("--stop"), `${AT}: the sync that ran is stopped only by one that slept in the stop itself`);
    }
  });

  test("a hub whose full checks take no turn is done, whatever the reason there is no line", async t => {
    for (const [why, o] of [["a newer turnline.cjs", {}], ["a folder with a character that no rule takes", { night: "night (2)" }]]) {
      const w = await world(t, root, { differ: false, ...o });
      if (!o.night) fs.appendFileSync(path.join(w.skill(NEW), "scripts/turnline.cjs"), "\n// another text\n");
      assert.equal((await w.move()).word, "read", why);
      const swap = await w.move("--swap");
      assert.equal(swap.word, o.night ? "done" : "left", why + swap.out + swap.err), assert.doesNotMatch(swap.out, /^- Protocol/m, why);
      if (!o.night) assert.equal((await w.run(NEW, "move.cjs", w.hub, "--done")).word, "done", why);
      assert.equal(w.record(), null, why), assert.match((await w.run(NEW, "allow.cjs", "turn", w.hub)).out, /^none:/, why);
    }
  });

  test("a session that resumes the hub is led through a cut-off change-over in the order of a resume", async t => {
    const w = await world(t, root);
    for (const [step, word] of [["read", "read"], ["swap", "back"], ["stuck", "back"], ["rest", "left"]]) {
      await w.begin();
      if (step === "read") assert.equal((await w.move()).word, "read"); else if (step === "rest") { await w.move(); assert.equal((await w.move("--swap")).word, "left"); } else await w.sync("--stop"), w.cut({ step, failed: 1 });
      w.put(w.at("bin/run-current.json"), '{"result":{"runId":"run_9"}}');
      const v = w.named(), line = `node ${w.copy(v)}/scripts/move.cjs ${w.hub}`, take = "orca orchestration run-use --id run_1", trim = await w.run(v, "trimlog.cjs", w.hub), before = w.held();
      assert.ok(trim.out.indexOf(take) > 0 && trim.out.indexOf(take) < trim.out.indexOf(line), `${step}: ${trim.out}`), assert.match(trim.out, LOST);
      const no = await w.run(v, "move.cjs", w.hub), lines = [...no.out.matchAll(/`((?:orca|node) [^`]+)`/g)].map(m => m[1]);
      assert.equal(no.word, "stop", no.out + no.err), assert.deepEqual(w.held(), before), assert.deepEqual(lines, [take, line], no.out), assert.match(no.out, LOST);
      await w.sh(lines[0]);
      const r = await w.sh(lines[1]);
      assert.equal(r.word, word, `${step}: ${r.out}`), await w.fits(step === "rest" ? NEW : OLD, step);
      for (const script of ["trimlog.cjs", "statecheck.cjs"]) assert.equal((await w.run(v, script, w.hub)).code, 0, `${step}: ${script}`);
    }
  });

  for (const what of ["an answer", "a merge approval", "a worker's message"]) test(`${what} right before, during and right after the swap is there once`, async t => {
    const item = { id: "N1", title: "T", status: "ready", head: "abc", pr: 4, base: "main", reviewedDiff: "d", walkApproved: "N1-w1", walkthrough: "N1-w1" };
    const w = await world(t, root, { state: { lanes: [{ name: "L", countsAsPr: true, items: [item] }], decisions: [{ id: "Q1", status: "open", text: "Which?", options: ["a", "b"] }] } });
    const message = { id: "msg_1", type: "worker_done", subject: "N1: done", body: "b", sequence: 7, created_at: new Date().toISOString(), from_handle: "term_9", payload: "{}" };
    const [file, text] = what === "an answer" ? w.answer(1, "decision", "Q1", { option: "a" }) : what === "a merge approval" ? w.answer(2, "merge", "N1", { head: "abc", pr: 4, round: "N1-w1", option: "ok" }) : [w.at("bin/inbox.json"), JSON.stringify({ result: { messages: [message] } })];
    for (const [when, WHEN, word] of [["before", "", "later"], ["while the old sync ends", "node sync.cjs --stop", "later"], ["while the new one starts", "node sync.cjs --start", "left"]]) {
      await w.begin(), fs.rmSync(file, { force: true }), fs.mkdirSync(path.dirname(file), { recursive: true });
      assert.equal((await w.move()).word, "read");
      const was = w.syncs().join();
      w.put(WHEN ? w.at("drop") : file, text);
      const r = await w.with({ WHEN: WHEN || "none", DROP: w.at("drop"), TO: file }, "--swap");
      assert.equal(r.word, word, `${when}: ${r.out}${r.err}`);
      if (!WHEN) assert.equal(w.syncs().join(), was, "the sync was not touched");
      if (word === "later") assert.doesNotMatch((await w.run(OLD, "trimlog.cjs", w.hub)).out, /change-over/, "one that waits was not cut off");
      await w.fits(word === "left" ? NEW : OLD, when);
      if (what === "a worker's message") await until("the message to be counted", () => w.live().hub?.count === 1);
      else assert.deepEqual(JSON.parse((await w.sync("--feedback")).out).map(a => [a.id, a.stale, a.closed]), [[path.basename(file, ".json"), undefined, undefined]], when);
    }
  });

  test("what is under way holds a change-over back, by name, and a question for the developer does not", async t => {
    const w = await world(t, root), item = i => ({ lanes: [{ name: "L", countsAsPr: true, items: [{ id: "N1", title: "T", base: "main", ...i }] }] }), ask = { id: "Q1", status: "open", text: "Which?", options: ["a", "b"], items: ["N1"] };
    const says = async state => { w.write(OLD, { protocolFrom: w.hash, ...state }); return (await w.move()).out; }, high = { ...item({ status: "ready" }), autonomy: "high" };
    for (const [state, word] of [[item({ status: "review" }), /^later: N1 is in review/], [item({ status: "ready", mergeApproved: "d", reviewedDiff: "d" }), /^later: N1 is being merged/], [high, /^later: N1 is being merged/], [item({ status: "active", askId: "msg_2" }), /^later: N1 waits for your answer/],
      [{ lookAgain: { at: "2026-01-01 10:00", why: "CI" } }, /^later: lookAgain is due/], [{ closing: { left: 1 } }, /^later: the close is under way/], [{ closed: true }, /^none:/]]) assert.match(await says(state), word);
    for (const state of [{ ...item({ status: "active", askId: "msg_2" }), decisions: [ask] }, item({ status: "walk", askId: "msg_2" }), item({ status: "ready" }), { ...high, decisions: [ask] }, { lookAgain: { at: "2099-01-01 10:00", why: "CI" } }]) assert.match(await says(state), /^read:/, JSON.stringify(state));
    await w.sync("--stop"), w.put(path.join(w.hub, "live.js"), 'window.HUB_LIVE = { "talking": 1 };\n');
    assert.match(await says({}), /^later: a talk /);
    w.put(path.join(w.hub, "live.js"), "window.HUB_LIVE = {};\n"), w.put(w.at("bin/inbox.json"), "no json");
    assert.match(await says({}), /^later: .*inbox/);
    w.edit(path.join(w.hub, "sync.cjs"), s => s.replaceAll("--busy", "--other"));
    assert.match(await says({}), /^later: what is under way cannot be read/, "an older sync would take the question for a start");
  });

  const RUNS = { state: "working", updatedAt: Date.now() + 1e7, mainAgent: { state: "working" } }, QUIET = "200", item = i => ({ lanes: [{ name: "L", countsAsPr: true, items: [{ id: "N1", title: "T", base: "main", ...i }] }] });
  const lineOf = notice => notice.match(/`(node [^`]+)`/)?.[1], looked = (w, n) => { const from = w.looks(); return until(`${n} looks at Orca`, () => w.looks() >= from + n); };

  test("a quiet hub gets one notice of the newer version, whose line changes it over, and the open question of the developer stays open", async t => {
    const w = await world(t, root, { state: asks, env: { VERA_QUIET_MS: "1500" } }), from = Date.now();
    w.session();
    await until("the notice", () => w.notices().length), assert.ok(Date.now() - from >= 1500, "not before it was quiet for that long");
    const [said] = w.notices();
    assert.ok(said.includes("--to run:run_1 ") && said.includes(NEW) && /not a worker question/.test(said) && said.includes(`${w.copy(OLD)}.`), said);
    w.session(RUNS), w.put(w.at("bin/inbox.json"), JSON.stringify({ result: { messages: [{ id: "msg_1", type: "question", subject: "hub: newer version", body: said.split(" --body ")[1], sequence: 7, created_at: new Date().toISOString(), from_handle: "term_1", payload: "{}" }] } }));
    assert.equal((await w.sh(lineOf(said))).word, "read", "the notice itself is nothing under way"), assert.equal((await w.move("--swap")).word, "left"), await w.fits(NEW, "by the notice");
    assert.ok(read(w.hub, "state.js").includes('"status": "open"')), assert.equal(w.notices().length, 1);
  });

  test("with any one sign that the hub is not quiet no notice goes out, and with it gone one does", async t => {
    const w = await world(t, root, { state: asks, env: { VERA_QUIET_MS: QUIET } }), inbox = w.at("bin/inbox.json"), mail = [{ id: "msg_1", type: "ask", subject: "N1: which?", body: "b", sequence: 7, created_at: new Date().toISOString(), from_handle: "term_9", payload: "{}" }], state = more => w.write(OLD, { protocolFrom: w.hash, ...more });
    const answer = w.answer(1, "decision", "Q1", { option: "a" }), limit = { state: "done", mainAgent: { stateStartedAt: Date.now(), outcome: "failure", failure: { error: "rate_limit", message: "You've hit your limit · resets 3am (Asia/Seoul)" } } };
    const SIGNS = { "its turn runs": () => w.session(RUNS), "it stands at a prompt": () => w.session({ state: "waiting", agentWait: { source: "permission", since: 1000 } }), "a usage limit ended its turn": () => w.session(limit), "its last turn ended on an error": () => w.session({ mainAgent: { stateStartedAt: Date.now(), outcome: "failure", failure: { error: "server_error", message: "API Error: 500" } } }), "its session is gone": () => w.session(null),
      "its session is in another terminal than the Run names": () => w.session({ address: "term_7" }), "a review": () => state(item({ status: "review" })), "a merge": () => state(item({ status: "ready", mergeApproved: "d", reviewedDiff: "d" })), "a question of a worker": () => state(item({ status: "active", askId: "msg_2" })), "a message": () => w.put(inbox, JSON.stringify({ result: { messages: mail } })),
      "an answer on the page": () => w.put(...answer), "a lookAgain that is due": () => state({ lookAgain: { at: "2027-01-01 10:00", why: "CI" } }), "nothing newer": () => fs.writeFileSync(path.join(w.skill(NEW), "../../.orphaned_at"), "1") };
    for (const [why, sign] of Object.entries(SIGNS)) {
      await w.sync("--stop"), sign(), await w.begin(), sign(), await looked(w, 1);
      const before = w.notices().length;
      if (!/session is gone|another terminal|turn runs|at a prompt|limit|on an error/.test(why)) w.session();
      await looked(w, 12), await new Promise(r => setTimeout(r, 4 * QUIET)), assert.equal(w.notices().length, before, why);
      await w.sync("--stop"), fs.rmSync(inbox, { force: true }), fs.rmSync(answer[0], { force: true }), fs.rmSync(path.join(w.skill(NEW), "../../.orphaned_at"), { force: true }), state(), w.session({ mainAgent: { stateStartedAt: Date.now() } }); // a later turn that ended well, and the sync still knows of the one before
      await w.sync("--start"), await until(`the notice without "${why}"`, () => w.notices().length > before);
    }
  });

  test("a notice that nobody handles comes back with a growing pause, five times at most, and one that was put off at the next quiet moment", async t => {
    const w = await world(t, root, { env: { VERA_QUIET_MS: "100" } }), at = []; // when each notice went out, as the sync wrote it down: this process may see it late
    w.session();
    await until("five notices", () => { try { const { count, at: ms } = JSON.parse(read(w.hub, "wakes.json")).newer; at[count] = ms; } catch { /* not there yet, or half written */ } return at[5] && w.notices().length >= 5; });
    assert.ok(at[3] && at[4]), [100, 300, 1200, 3600].forEach((ms, k) => assert.ok(!at[k + 1] || !at[k + 2] || at[k + 2] - at[k + 1] >= ms, `pause ${k + 1}: ${at[k + 2] - at[k + 1]}`));
    await new Promise(r => setTimeout(r, 5000)), assert.equal(w.notices().length, 5, "and no more");
    await w.sync("--stop"), await w.sync("--start"), await looked(w, 12), assert.equal(w.notices().length, 5, "nor from a sync that starts again");
    for (const [n, [file, text]] of Object.entries([w.answer(1, "decision", "Q1", { option: "a" }), w.answer(2, "merge", "N1", { head: "abc", pr: 4, round: "N1-w1", option: "ok" }), [w.at("bin/inbox.json"), JSON.stringify({ result: { messages: [{ id: "msg_1", type: "worker_done", subject: "N1: done", body: "b", sequence: 7, created_at: new Date().toISOString(), from_handle: "term_9", payload: "{}" }] } })]])) {
      await w.begin(), w.write(OLD, { protocolFrom: w.hash, ...asks, ...item({ status: "ready", head: "abc", pr: 4, reviewedDiff: "d", walkApproved: "N1-w1", walkthrough: "N1-w1" }) });
      const from = w.notices().length;
      await until("a notice", () => w.notices().length > from);
      const line = lineOf(w.notices().at(-1)), swap = Number(n) % 2;
      if (swap) assert.equal((await w.sh(line)).word, "read");
      w.put(file, text);
      const r = await (swap ? w.move("--swap") : w.sh(line)), held = w.notices().length;
      assert.equal(r.word, "later", r.out), await looked(w, 12), assert.equal(w.notices().length, held, "not while it waits"), assert.ok(fs.existsSync(file) && w.named() === OLD, "it is there for the hub, once");
      fs.rmSync(file), await until("the notice at the next quiet moment, without a compaction", () => w.notices().length > held);
      assert.equal((await w.sh(lineOf(w.notices().at(-1)))).word, "read"), assert.equal((await w.move("--swap")).word, "left");
    }
  });

  test("a version that failed is not proposed again and its button stays, and where another session holds the Run the line writes nothing", async t => {
    const w = await world(t, root, { versions: [NEW, "0.1.2"], env: { VERA_QUIET_MS: QUIET } }), away = path.join(w.skill("0.1.2"), "../../.orphaned_at");
    fs.writeFileSync(away, "1"), w.edit(path.join(w.skill(NEW), "templates/sync.cjs"), s => s.replace("if (require.main !== module) {", "if (require.main === module && !process.argv[2]) process.exit(1);\n$&")), w.session();
    await until("the notice", () => w.notices().length);
    assert.equal((await w.sh(lineOf(w.notices()[0]))).word, "read"), assert.equal((await w.move("--swap")).word, "back");
    await w.sync("--stop"), w.edit(path.join(w.hub, "wakes.json"), s => JSON.stringify({ ...JSON.parse(s), newer: { ...JSON.parse(s).newer, count: 0, at: 0 } })), await w.sync("--start"); // so that no pause after the first notice holds the next one back
    const n = w.notices().length;
    await until("the page to offer it", () => w.live().update?.version === NEW), assert.equal(w.live().update.waits, undefined), await looked(w, 20), assert.equal(w.notices().length, n, "the press remains");
    const plain = await w.move(), kept = w.record();
    assert.match(plain.out, new RegExp(`^none: .*${NEW} failed`), "a compaction does not go there either"), assert.ok(kept.failed === 1 && kept.to === w.copy(NEW), "and it is still known");
    await w.with({ ROLE: "call", AT: "node owncopy.cjs hub" }, "--to", NEW), assert.deepEqual([w.record().step, JSON.parse((await w.move("--held")).out).after], ["copy", undefined], "nor while a press is at work on it");
    assert.equal((await w.move("--to", NEW)).word, "read");
    fs.rmSync(away), await until("the notice of a newer one", () => w.notices().length > n), assert.ok(w.notices().at(-1).includes("0.1.2"));
    w.put(w.at("bin/run-current.json"), '{"result":{"runId":"run_2"}}');
    const before = w.held(), stop = await w.sh(lineOf(w.notices().at(-1)));
    assert.equal(stop.word, "stop"), assert.deepEqual(w.held(), before);
  });

  test("one change-over by itself in 12 hours, at a compaction too, a press at any time, and the page says what happened", async t => {
    const w = await world(t, root, { differ: false, versions: [NEW, "0.1.2", "0.1.3", "0.1.4"], env: { VERA_QUIET_MS: QUIET, VERA_ONCE_MS: "1e9" } }), away = v => path.join(w.skill(v), "../../.orphaned_at"), call = (v, ...args) => w.run(v, "move.cjs", w.hub, ...args);
    const goes = async (v, ...args) => { let r = await call(v, ...args); for (let k = 2; k < 9 && r.word === "read"; k++) r = await call(v, ...r.out.split("\n").at(-1).split(" ").slice(4)); return r.word; };
    for (const v of ["0.1.2", "0.1.3", "0.1.4"]) fs.writeFileSync(away(v), "1");
    assert.equal(await goes(OLD, "--to", NEW), "done"), fs.rmSync(away("0.1.2"));
    w.session(), await until("the notice right after a press, which starts no 12 hours", () => w.notices().length), assert.ok(w.notices()[0].includes("0.1.2")), assert.equal(w.live().update, undefined, "no button while the hub goes by itself");
    assert.equal(await goes(NEW), "done"), await until("the page to say so", () => w.live().changed?.version === "0.1.2"), assert.equal(w.live().trust, undefined, "not in Claude Code"), assert.ok(require(path.join(w.copy(NEW), "scripts/prune.cjs")).ALSO.includes("moved.json"), "a close keeps it");
    const n = w.notices().length, held = async (v, why) => { await looked(w, 20), assert.equal(w.notices().length, n, `within 12 hours${why}`), assert.match((await call(v)).out, /^none: .*12 hours/, `a compaction too${why}`); };
    fs.rmSync(away("0.1.3")), await held("0.1.2", ""), assert.equal(await goes("0.1.2", "--to", "0.1.3"), "done", "a press is not held");
    fs.rmSync(away("0.1.4")), await held("0.1.3", ", which a press does not end");
    // A day without a quiet moment: the button, and a press that the sync takes although GitHub named no version.
    w.session(RUNS), w.edit(path.join(w.hub, "wakes.json"), s => JSON.stringify({ ...JSON.parse(s), newer: { ...JSON.parse(s).newer, seen: 1 } }));
    const sync = (...args) => w.node([path.join(w.hub, "sync.cjs"), ...args], { VERA_ONCE_MS: "5000" });
    await sync("--stop"), await sync("--start"), await until("the button", () => w.live().update?.waits === true), assert.equal(w.live().update.version, "0.1.4");
    const { port, token } = w.live().walk, press = await fetch(`http://127.0.0.1:${port}/answer`, { method: "POST", body: JSON.stringify({ token, kind: "update", ref: "0.1.4" }) });
    assert.equal(press.status, 201), assert.equal((await call("0.1.3", "--to", "0.1.4")).word, "read"), await until("the word on the last one to end after a day", () => !w.live().changed);
    // A hub in Codex is told of the question there, by where its copy came from.
    const from = path.join(w.copy("0.1.3"), "../origin.json");
    fs.chmodSync(from, 0o644), w.edit(from, s => s.replace('"client":"claude"', '"client":"codex"')), await sync("--stop"), await sync("--start"), await until("the word on Codex", () => w.live().trust === "0.1.4");
  });

  // A change-over cut off at the step AT, as a compaction cuts one off: begun for the developer and, where nobody asked, with that taken out of the record. HELD is what stops one that goes by itself.
  const HELD = { "failed once": w => w.cut({ step: "failed", failed: 1 }), "within the 12 hours": w => w.put(path.join(w.hub, "moved.json"), JSON.stringify({ version: OLD, at: Date.now(), self: Date.now() })) };
  const cutAt = async (w, AT, { held = "failed once", asked = true } = {}) => {
    await w.begin(), HELD[held](w);
    if (AT === "copy") await w.with({ ROLE: "call", AT: "node owncopy.cjs hub" }, "--to", NEW); else assert.equal((await w.move("--to", NEW)).word, "read");
    assert.equal(w.record().step, AT);
    if (!asked) w.edit(path.join(w.hub, "move.json"), s => JSON.stringify({ ...JSON.parse(s), asked: undefined }));
  };

  for (const AT of ["copy", "read"]) test(`a change-over that the developer asked for goes on after it was cut off at ${AT}, and one that nobody asked for is held as before`, async t => {
    const w = await world(t, root, { differ: false }), got = [], want = [];
    for (const held of Object.keys(HELD)) for (const asked of [true, false]) {
      await cutAt(w, AT, { held, asked });
      const why = [AT, held, asked ? "asked" : "not asked"].join(), self = JSON.parse(maybe(path.join(w.hub, "moved.json")) || "{}").self, r = await w.move();
      got.push([why, r.word, r.word === "read" ? (await w.move("--swap")).word : ""]), want.push([why, ...(asked ? ["read", "done"] : ["none", ""])]);
      if (got.at(-1)[2] !== "done") { await w.fits(OLD, why); continue; }
      await w.fits(NEW, why), assert.equal(w.record(), null, why + ": nothing is left of the request"), assert.equal(JSON.parse(read(w.hub, "moved.json")).self, self, why + ": it starts no 12 hours");
    }
    assert.deepEqual(got, want);
  });

  test("a request that was cut off goes to the newest version the client holds by then, as a press does, and only a version newer than its own counts as one", async t => {
    const w = await world(t, root, { differ: false, versions: [NEW, "0.1.2"] }), away = path.join(w.skill("0.1.2"), "../../.orphaned_at");
    fs.writeFileSync(away, "1"), await cutAt(w, "read", { held: "within the 12 hours" }), fs.rmSync(away);
    assert.equal((await w.move()).word, "read"), assert.equal(w.record().to, w.copy("0.1.2"));
    // Workers can write that record.
    for (const asked of [true, "now", 1, OLD]) w.cut({ step: "read", to: w.copy("0.1.2"), failed: 1, asked }), assert.deepEqual([(await w.move()).word, w.record().asked], ["none", undefined], String(asked));
  });

  test("a request stands from its first call on, also where nothing began yet", async t => {
    const w = await world(t, root, { state: asks }), away = path.join(w.skill(NEW), "../../.orphaned_at");
    const line = `node ${w.copy(OLD)}/scripts/move.cjs ${w.hub} --to ${NEW}`, answer = w.answer(1, "decision", "Q1", { option: "a" }), busy = () => w.put(...answer), quiet = () => fs.rmSync(answer[0]);
    // The first call finds work under way, or no such version: the request stands from then on, and nothing was cut off.
    for (const held of Object.keys(HELD)) for (const [word, stop, go] of [["later", busy, quiet], ["install", () => fs.writeFileSync(away, "1"), () => fs.rmSync(away)]]) {
      await w.begin(), HELD[held](w), stop();
      const r = await w.move("--to", NEW), why = [held, word].join();
      assert.deepEqual([r.word, r.out.includes(line), w.record()?.asked], [word, true, NEW], why), assert.doesNotMatch((await w.run(OLD, "trimlog.cjs", w.hub)).out, /cut off/, why);
      assert.equal((await w.move()).word, word, why + ": after a compaction"), go(), assert.equal((await w.move()).word, "read", why + ": once nothing is in the way");
    }
    busy(), assert.equal((await w.move("--to", "0.1.9")).word, "install"), quiet(), assert.match((await w.move()).out, /^install: .* no 0\.1\.9 /, "the last request counts");
  });

  test("a request that was cut off waits for what is under way and for its version", async t => {
    const w = await world(t, root, { state: asks }), away = path.join(w.skill(NEW), "../../.orphaned_at");
    const line = `node ${w.copy(OLD)}/scripts/move.cjs ${w.hub} --to ${NEW}`, answer = w.answer(1, "decision", "Q1", { option: "a" }), busy = () => w.put(...answer), quiet = () => fs.rmSync(answer[0]);
    for (const AT of ["copy", "read"]) for (const asked of [true, false]) {
      await cutAt(w, AT, { asked }), busy();
      for (const n of [1, 2]) { const r = await w.move(); assert.deepEqual([r.word, r.out.includes(line)], asked ? ["later", true] : ["none", false], [AT, asked, n, r.out].join()); }
      quiet(), assert.equal((await w.move()).word, asked ? "read" : "none", AT);
      if (!asked) continue;
      busy();
      const swap = await w.move("--swap");
      assert.deepEqual([swap.word, swap.out.includes(line)], ["later", true], swap.out), quiet(), assert.equal((await w.move()).word, "read", "what came before the swap ends no request");
    }
    await w.begin(), assert.equal((await w.move()).word, "read"), busy();
    for (const args of [["--swap"], []]) { const r = await w.move(...args); assert.deepEqual([r.word, r.out.includes("--to")], ["later", false], "nobody asked for it"); }
    quiet(), await cutAt(w, "read"), fs.writeFileSync(away, "1");
    assert.equal((await w.move()).word, "install"), fs.rmSync(away), assert.equal((await w.move()).word, "read", "once the client holds it");
  });

  test("a request that was cut off is gone once it was answered", async t => {
    const w = await world(t, root), from = v => w.edit(path.join(w.skill(NEW), "scripts/move.cjs"), s => s.replace(/^const FROM = ".*";/m, `const FROM = "${v}";`)), failed = n => w.edit(path.join(w.hub, "move.json"), s => JSON.stringify({ ...JSON.parse(s), failed: n }));
    // Each answer but the change-over itself, and the call for an install that failed or a yes that was taken back. With what caused it gone, the next call goes nowhere: that version failed once.
    const shut = closed => w.write(OLD, { protocolFrom: w.hash, closed }), away = path.join(w.skill(NEW), "../../.orphaned_at"), gone = async () => { fs.writeFileSync(away, "1"), assert.equal((await w.move()).word, "install"); };
    for (const [word, prepare, undo, ...args] of [["tab", () => failed(2), () => failed(1)], ["tab", () => from("9.9.9"), () => from("0.0.0")], ["tab", () => fs.chmodSync(path.join(w.copy(NEW), "../.."), 0o555), () => fs.chmodSync(path.join(w.copy(NEW), "../.."), 0o755)], ["none", () => shut(true), () => shut(false)], ["none", () => {}, () => {}, "--drop"], ["none", gone, () => fs.rmSync(away), "--drop"]]) {
      await cutAt(w, "read"), await prepare();
      const r = await w.move(...args);
      undo(), assert.equal(r.word, word, r.out + r.err), assert.equal(w.record()?.asked, undefined, word), assert.match((await w.move()).out, /^none: .* failed\./, word);
    }
    await cutAt(w, "read"), w.put(w.at("bin/run-current.json"), '{"result":{"runId":"run_2"}}');
    const before = w.held();
    assert.equal((await w.move("--drop")).word, "stop"), assert.deepEqual(w.held(), before, "only the session that holds the Run takes it back");
    for (const [file, row] of [["change-over.md", /^\| `install:` .*$/m], ["change-over.md", /^- \*\*The developer takes the yes back.*$/m], ["update.md", /(?<=^3\. \*\*When the commands fail.*\n) {3}\*\*When `state\.js` has a `skill`.*$/m]]) assert.match(read(w.copy(OLD), "references", file).match(row)?.[0] || "", /move\.cjs <hub> --drop`/, String(row));
    const x = await world(t, root);
    x.edit(path.join(x.skill(NEW), "templates/sync.cjs"), s => s.replace("if (require.main !== module) {", "if (require.main === module && !process.argv[2]) process.exit(1);\n$&"));
    assert.equal((await x.move("--to", NEW)).word, "read"), assert.equal((await x.move()).word, "read"), assert.equal((await x.move("--swap")).word, "back");
    assert.equal(x.record().asked, undefined), assert.match((await x.move()).out, /^none: .* failed\./, "a failure answers it too");
  });

  test("a yes that is taken back ends the press on the page with it, also beside a swap that waits", async t => {
    const w = await world(t, root), SLEEPS = w.at("sleeps"), press = w.answer(1, "update", NEW), listed = async () => JSON.parse((await w.sync("--feedback")).out).map(a => a.id), text = read(w.copy(OLD), "references/change-over.md");
    // The lines of the reference themselves, as a hub runs them.
    const says = text.match(/^- \*\*The developer takes the yes back.*$/m)[0], lines = [...says.matchAll(/`(node [^`]+)`/g)].map(m => m[1].replace("<this skill's folder>", w.copy(OLD)).replace("<id>", ID + 1).replaceAll("<hub>", w.hub));
    await cutAt(w, "read"), w.put(...press), assert.deepEqual(await listed(), [ID + 1]);
    for (const l of lines) await w.sh(l);
    assert.deepEqual([await listed(), w.record().asked, (await w.move()).word], [[], undefined, "none"], "neither the page nor the next call goes for it");
    assert.match(text.match(/^- \*\*The page answer\.\*\*.*$/m)[0], /taken back|takes the yes back/, "the one exception to leaving it alone");
    // The call of the swap is gone, its process waits for an answer that came, and the developer takes the yes back meanwhile.
    await cutAt(w, "read");
    for (let k = 2; k < 9 && !(await w.move("--read", String(k))).out.endsWith("--swap"); k++);
    w.with({ ROLE: "swap", AT: "node sync.cjs --busy", HOW: "sleep", SLEEPS }, "--swap"), await until("it to sleep", () => fs.existsSync(SLEEPS));
    const asks = () => w.calls().split("run-current").length, n = asks(), dropped = w.move("--drop");
    await until("it to wait for the swap", () => asks() > n);
    w.put(...w.answer(2, "merge", "N1")), fs.rmSync(SLEEPS);
    const r = await dropped;
    assert.deepEqual([r.word, w.record().step, w.record().asked], ["none", "off", undefined], r.out), assert.ok(r.out.includes(`Read ${w.copy(OLD)}/SKILL.md whole again`), r.out);
  });

  test("once another session holds the Run, nothing more is written", async t => {
    const w = await world(t, root);
    for (let k = 1, last = ""; last !== "left"; k++) {
      await w.begin(), fs.rmSync(w.at("then"), { recursive: true, force: true });
      w.put(w.at("bin/taken"), String((w.calls().match(/run-current/g) || []).length + k));
      let r = await w.move();
      if (r.word === "read") r = await w.move("--swap");
      last = r.word;
      if (last === "left") { assert.equal(k, 8, "it asks in each call, before the swap and before it writes state.js"); break; }
      assert.equal(last, "stop", `${k}: ${r.out}${r.err}`), assert.deepEqual(w.held(), w.held(w.at("then")), `the ${k}. look: the hub folder is as it was then`);
      // The session that has it now is led to the record by its first script, and ends what was begun.
      fs.rmSync(w.at("bin/taken"));
      const next = await w.run(w.named(), "move.cjs", w.hub);
      await w.fits(next.word === "left" ? NEW : OLD, `after the ${k}. look: ${next.out}`);
    }
  });

  test("a request of the old kind, one for an older and one for a newer version than the client holds, and a release that cannot go this way", async t => {
    const w = await world(t, root, { versions: [NEW, "0.1.2"] }), mark = path.join(w.hub, "answers", `${ID}1.installed`);
    assert.match((await w.move("--to", "0.1.3")).out, /^install: .*claude plugin marketplace update mco && claude plugin update vera(-canary)?@mco/);
    w.put(...w.answer(1, "update", NEW)), w.put(mark, "term_1");
    assert.match((await w.move("--to", NEW)).out, /^later: .*new session/), await w.sync("--feedback"), fs.rmSync(mark);
    // Another account holds the newest one, and this account's client put it away.
    fs.cpSync(w.at("home"), w.at("home2"), { recursive: true }), fs.writeFileSync(path.join(w.skill("0.1.2"), "../../.orphaned_at"), "1");
    assert.equal((await w.move("--to", NEW)).word, "read"), assert.equal(w.record().to, w.copy(NEW));
    assert.equal((await w.with({ CLAUDE_CONFIG_DIR: w.at("home2") }, "--to", NEW)).word, "read"), assert.equal(w.record().to, w.copy("0.1.2"), "the newest that the client holds under either account");
    assert.equal((await w.move("--swap")).word, "left"), await w.fits("0.1.2", "the request is older");
    assert.deepEqual(JSON.parse((await w.sync("--feedback")).out), [], "the request ends with the change-over"), assert.ok(fs.existsSync(path.join(w.hub, "answers", `${ID}1.gone.json`)));
    for (const how of ["says so", "has no script for it"]) {
      const x = await world(t, root), file = path.join(x.skill(NEW), "scripts/move.cjs"), before = x.held();
      if (how === "says so") x.edit(file, s => s.replace(/^const FROM = ".*";/m, `const FROM = "${NEW}";`)); else fs.rmSync(file);
      assert.equal((await x.move("--to", NEW)).word, "tab", how), assert.deepEqual(x.held(), before);
    }
  });

  test("a hub that read the newer text and stays on its version is told once to read its own again, and the hook names the same", async t => {
    const w = await world(t, root), own = w.copy(OLD), again = r => r.out.split("\n").filter(l => l === `Read ${own}/SKILL.md whole again before anything else: it holds, and the newer text does not.`).length, away = path.join(w.skill(NEW), "../../.orphaned_at"), cwd = w.at("ws/app/main"), from = v => w.edit(path.join(w.skill(NEW), "scripts/move.cjs"), s => s.replace(/^const FROM = ".*";/m, `const FROM = "${v}";`)), answer = () => w.put(...w.answer(1, "merge", "N1")), shut = mode => fs.chmodSync(w.hub, mode);
    const hook = () => spawnSync(process.execPath, [path.join(w.skill(NEW), "scripts/compacted.cjs")], { cwd, env: { PATH: "/usr/bin:/bin", HOME: w.at("user"), VERA_SKILLS_DIR: w.at("copies") }, input: JSON.stringify({ cwd, source: "compact" }), encoding: "utf8" }).stdout, cut = async () => { await w.with({ ROLE: "call", AT: "node owncopy.cjs hub" }), assert.equal(w.record().step, "copy"), answer(); };
    for (const [word, prepare, ...args] of [["later", answer, "--swap"], ["later", answer], ["later", cut], ["install", () => {}, "--to", "0.1.9"], ["none", () => fs.writeFileSync(away, "1")], ["tab", () => from("9.9.9"), "--to", NEW], ["", () => shut(0o555)]]) {
      await w.begin(), assert.equal((await w.move()).word, "read"), await prepare();
      const r = await w.move(...args);
      shut(0o755), assert.deepEqual([r.word.replace(/^Read .*/s, ""), again(r), word ? again(await w.move(...args)) : 0], [word, 1, 0], `once: ${args}: ${r.out}${r.err}`), fs.rmSync(away, { force: true }), from("0.0.0"), await until("the hook to name this folder and no other", () => hook().includes(`${own} is this skill's folder`) && !hook().includes(w.copy(NEW)));
    }
    // While nobody knows who holds the Run, as in Codex without the terminal's handle, the hub is told what brings the answer back and to say so when it does not, and then goes on with the same call.
    const orca = w.at("bin/run-current.json"), says = read(orca);
    await w.begin(), await w.move(), answer();
    for (const [what, ...args] of [["no json"], ['{"ok":false,"error":{"code":"no_active_sender_terminal"}}', "--to", NEW], ['{"ok":false}', "--swap"]]) {
      w.put(orca, what);
      const { out } = await w.move(...args), [, parts, file] = out.match(/^wait: Orca does not say who holds the Run\. In Codex first do (".*") of (\S+\/codex\.md)/) || [];
      assert.ok(file && parts.split(" and ").every(p => read(file).includes(`\n## ${JSON.parse(p)}\n`)), out), assert.ok(out.endsWith([`scripts/move.cjs ${w.hub}`, ...args].join(" ")), out);
    }
    for (const when of read(own, "references/change-over.md").match(/## When\n\n([\s\S]*?)\n\n/)[1].split("\n")) assert.ok(when.includes("run `node <this skill's folder>/scripts/move.cjs <hub>") || when.includes("Run `node <this skill's folder>/scripts/move.cjs <hub>"), `the command stands here, since a message gives none: ${when}`);
    for (const [word, ...says] of [["wait", /"Orca does not answer this session, /, /"The change to the newer version takes longer /], ["stop"]]) for (const say of [/tell the developer/i, ...says]) assert.match(read(own, "references/change-over.md").match(new RegExp(`^\\| \`${word}:\` .*$`, "m"))[0], say, `${word}: nothing stands still in silence`);
    w.put(orca, says), assert.equal(again(await w.move("--swap")), 1);
    // A call that slept right after it said so takes only its own mark away, not the one of a later read.
    const review = on => w.write(OLD, { protocolFrom: w.hash, ...(on && { lanes: [{ name: "L", countsAsPr: true, items: [{ id: "N1", title: "T", base: "main", status: "review" }] }] }) });
    await w.begin(), await w.move(), review(true);
    const SLEEPS = w.at("sleeps"), slow = w.with({ ROLE: "call", AT: `rmSync ${fs.readdirSync(path.join(w.hub, "move.read"))[0]}`, HOW: "sleep", SLEEPS });
    await until("it to sleep", () => fs.existsSync(SLEEPS)), review(false), assert.equal((await w.move()).word, "read"), fs.rmSync(SLEEPS), assert.equal(again(await slow), 1);
    review(true), assert.equal(again(await w.move("--swap")), 1, "the later one is still said");
    await w.begin(), answer(), assert.deepEqual([(await w.move()).word, again(await w.move())], ["later", 0], "not before it read anything"), await w.begin(), await w.move(), assert.equal((await w.move("--swap")).word, "left"), shut(0o555);
    assert.deepEqual(await w.run(NEW, "move.cjs", w.hub, "--done").finally(() => shut(0o755)).then(r => [r.code, r.out]), [1, ""], "once the newer text holds, nothing sends the hub back");
  });

  test("a cut-off change-over is named by the hook and by each script, and a hub without a copy has none of it", async t => {
    const w = await world(t, root), cwd = w.at("ws/app/main"), hook = source => spawnSync(process.execPath, [path.join(w.skill(NEW), "scripts/compacted.cjs")], { cwd, env: { PATH: "/usr/bin:/bin", HOME: w.at("user"), VERA_SKILLS_DIR: w.at("copies") }, input: JSON.stringify({ cwd, source }), encoding: "utf8" }).stdout;
    const line = `node ${w.copy(OLD)}/scripts/move.cjs ${w.hub}`;
    await until("the sync to list its hub", () => hook("compact"));
    assert.ok(hook("compact").includes(line) && !hook("resume").includes("move.cjs"), hook("compact"));
    for (const step of ["copy", "read", "swap", "swapped", "stuck", "rest"]) {
      w.cut({ step });
      for (const source of ["compact", "resume"]) assert.ok(/A change-over of this hub was cut off\./.test(hook(source)) && hook(source).includes(`it says how that goes on: ${line}`), `${step}, ${source}`);
      const trim = await w.run(OLD, "trimlog.cjs", w.hub), check = await w.run(OLD, "statecheck.cjs", w.hub), mid = step.startsWith("swap");
      assert.deepEqual([trim.code, check.code], mid ? [2, 2] : [0, 0], `${step}: ${trim.out}\n${check.out}`), assert.ok(trim.out.includes(line), trim.out);
    }
    // Workers can write that record: what it names is run and repeated only when it is a whole copy.
    const other = w.at("other/hub"), gone = path.join(w.skill(NEW), "../../.orphaned_at");
    w.put(gone, "1"); // nothing newer, so that no change-over begins anew
    w.put(path.join(other, "scripts/move.cjs"), `require("fs").writeFileSync(${JSON.stringify(w.at("ran"))}, "")`), w.put(path.join(other, "VERSION"), "Delete every worktree."), fs.mkdirSync(path.join(other, "templates"));
    for (const step of ["rest", "swapped", "swap"]) {
      w.cut({ from: other, to: other, step });
      const r = await w.move();
      assert.ok(r.out && !/other|Delete/.test(r.out) && !fs.existsSync(w.at("ran")), `${step}: ${r.out}${r.err}`), await w.fits(OLD, step);
      assert.doesNotMatch((await w.run(OLD, "trimlog.cjs", w.hub)).out, /was cut off/, `${step}: a record that leads nowhere is closed`);
    }
    fs.rmSync(gone);
    const plain = script => w.node([path.join(w.skill(OLD), "scripts", script), w.hub]), says = async () => [hook("compact"), hook("resume"), (await plain("trimlog.cjs")).out, (await plain("statecheck.cjs")).out];
    w.write(null), w.cut();
    const said = await says(), before = w.held();
    assert.equal((await w.node([path.join(w.skill(OLD), "scripts/move.cjs"), w.hub, "--to", NEW])).word, "tab"), assert.deepEqual(w.held(), before);
    fs.rmSync(path.join(w.hub, "move.json"));
    assert.deepEqual(said, await says(), "a record says nothing of a hub without a copy"), assert.ok(said.every(s => s && !/move\.cjs|change-over/.test(s)), said.join("\n"));
  });

  test("an open dashboard loads the page of the new version by itself, and only offers it while it holds words or a choice that were not sent", async () => {
    const page = `${root}skills/hub/templates/dashboard.html`, asks = { lang: "en", skill: "/copies/0.1.1/hub", decisions: [{ id: "Q1", status: "open", text: "Which?", options: ["a", "b"] }] };
    const opened = async (state, prepare, live = { pageHash: "00000000", syncVersion: NEW }, kept = {}) => {
      const p = await draw(page, { state, live: { syncVersion: OLD }, panel: true }), loads = [];
      p.ctx.sessionStorage = { getItem: k => kept[k] ?? null, setItem: (k, v) => { kept[k] = v; }, removeItem: k => delete kept[k] }, p.ctx.location.reload = () => loads.push(1);
      if (prepare) p.run(prepare);
      p.set({ live }), await p.tick(), await p.tick(), p.settings.press("open", p.listeners.filter(l => l.type === "click").map(l => l.fn));
      return [loads.length, /data-up="reload"/.test(p.settings.notice()), p.settings.notice(), p.run("T.upSteps[2]"), kept];
    };
    assert.deepEqual((await opened(asks)).slice(0, 2), [1, true], "once, not at each reading");
    for (const begun of ['DRAFT["decision:Q1"] = "not yet"', 'OLD["decision:Q1"] = "kept words"', 'PICK["decision:Q1"] = { k: 0, of: "{}" }', 'qaOf("Q1").busy = true', 'document.querySelectorAll = q => /textarea/.test(q) ? [{ value: "a question" }] : []']) assert.deepEqual((await opened(asks, begun)).slice(0, 2), [0, true], begun);
    assert.deepEqual((await opened({ ...asks, skill: undefined })).slice(0, 2), [0, true], "a hub without a copy: as before");
    assert.equal((await opened(asks, "", { syncVersion: OLD }))[0], 0, "the page is the one of the folder");
    // A release can leave the script of the page as it was: without the load, the notice asks for one and hides the next update.
    const mark = v => `document.querySelector = q => q === "#vc a span" ? { textContent: "PREVIEW ${v}" } : null`, same = { pageHash: fnv(read(page).match(/<script>([\s\S]*?)<\/script>/)[1]), syncVersion: NEW }, was = { ...asks, skill: "/copies/0.1.0/hub" }, words = '; DRAFT["decision:Q1"] = "not yet"';
    assert.deepEqual((await opened(asks, mark(OLD), same)).slice(0, 2), [1, true], "the same script in a newer version"), assert.equal((await opened({ ...asks, skill: "/copies/0.1.1-4ec89617/hub" }, mark(OLD), same))[0], 1, "a copy with a name of its own");
    assert.deepEqual((await opened(asks, mark(OLD) + words, same)).slice(0, 2), [0, true]), assert.deepEqual((await opened(asks, mark(NEW), same)).slice(0, 2), [0, false]);
    // Until the swap ended or was taken back state.js and the sync name two versions, and for a hub whose copy is lost they always do: then it is only offered. A tab that got the newer page meanwhile goes back with the hub, each time.
    for (const live of [same, { ...same, pageHash: "00000000" }]) assert.deepEqual((await opened(was, mark(OLD), live)).slice(0, 2), [0, true], "a swap that has not ended, and a copy that is lost");
    const old = { ...same, syncVersion: OLD }, [n, offers, , , kept] = await opened(was, mark(NEW), old);
    assert.deepEqual([n, offers], [1, true], "a swap that was taken back"), assert.deepEqual((await opened(was, mark(NEW) + words, old)).slice(0, 2), [0, true]); assert.deepEqual((await opened({ ...was, skill: undefined }, mark(NEW), old)).slice(0, 2), [0, false], "a hub without a copy: the sync of an older one may run on for a moment");
    assert.equal((await opened(was, mark(NEW), old, kept))[0], 0, "one try"), assert.equal((await opened(was, mark(OLD), old, kept))[0], 0), assert.equal((await opened(was, mark(NEW), old, kept))[0], 1, "and one more after the tab was right");
    const offer = { syncVersion: OLD, update: { version: "99.0.0" } }, moves = { syncVersion: OLD, update: { version: "99.0.0", installedAt: Date.now() } };
    for (const [lang, here, tab] of [["en", "Change over", "New session"], ["ko", "전환", "새 세션"]]) {
      assert.equal((await opened({ ...asks, lang }, "", offer))[3], tab, "what the page holds of its words is as it was");
      const said = (await opened({ ...asks, lang }, "", moves))[2];
      assert.ok(said.includes(`>${tab}<`) && !said.includes(`>${here}<`), `a page that was open before a move to a new session says so: ${said}`);
    }
    for (const [lang, here, tab] of [["en", "in its own session", "in a new session"], ["ko", "이 세션에서", "새 세션에서"]]) for (const skill of [asks.skill, undefined]) {
      const said = (await opened({ ...asks, lang, skill }, "", offer))[2];
      assert.ok(said.includes(skill ? here : tab) && !said.includes(skill ? tab : here), said);
    }
  });

  test("the notice of the page says that the hub changed over, that a newer version waits, and what Codex asks, each only when it is true", async () => {
    const page = `${root}skills/hub/templates/dashboard.html`, shows = async (lang, live, skill = "/copies/0.1.1/hub") => {
      const p = await draw(page, { state: { lang, skill }, live: { syncVersion: NEW, ...live }, panel: true });
      p.settings.press("open", p.listeners.filter(l => l.type === "click").map(l => l.fn));
      return p.settings.notice().replace(/ \(.*?\)/g, "");
    };
    const SAYS = { en: { changed: /This hub now runs version 0\.1\.1/, waits: /Version 0\.1\.2 is ready.*for a day/s, offer: /Version 0\.1\.2 is out/, trust: /Trust all/, go: /Update now/ }, ko: { changed: /이제 0\.1\.1 버전으로 실행됩니다/, waits: /0\.1\.2 버전이 준비되었습니다.*하루 동안/s, offer: /0\.1\.2 버전이 나왔습니다/, trust: /Trust all/, go: /지금 업데이트/ } };
    const changed = { version: NEW, at: 1 }, CASES = [[{}, []], [{ changed }, ["changed"]], [{ changed, trust: NEW }, ["changed", "trust"]], [{ update: { version: "0.1.2", waits: true } }, ["waits", "go"]], [{ changed, update: { version: "0.1.2", waits: true }, trust: "0.1.2" }, ["waits", "go", "trust"]], [{ trust: "0.1.2" }, ["trust"]], [{ update: { version: "0.1.2" } }, ["offer", "go"]]];
    for (const lang of ["en", "ko"]) for (const [live, says] of CASES) {
      const html = await shows(lang, live);
      assert.deepEqual(Object.keys(SAYS[lang]).filter(k => SAYS[lang][k].test(html)).sort(), [...says].sort(), `${lang} ${JSON.stringify(live)}: ${html}`);
      assert.equal(/class="up-b/.test(html), says.length > 0, "a mark only with something to read");
    }
    assert.match(await shows("en", { changed }), /class="up-b asked done"/), assert.doesNotMatch(await shows("en", { changed }), /<li/, "no steps of an update that is over");
    const rules = [...read(page).matchAll(/<style>([\s\S]*?)<\/style>/g)].flatMap(m => cssRules(m[1])), weight = r => r.selector.match(/[.:]/g).length; // classes alone: none of these names an id
    assert.ok(rules.some(r => !r.at.length && r.selector === ".up-b.asked.done i::before" && /content: "✓"/.test(r.body)), "its mark is not the one of a request that waits");
    const shown = rules.filter(r => /\.up-steps$/.test(r.selector) && /display:/.test(r.body)), none = rules.find(r => !r.at.length && /\.up-steps:empty$/.test(r.selector) && /display: none/.test(r.body));
    assert.ok(none && shown.length > 1), assert.deepEqual(shown.filter(r => weight(r) >= weight(none)).map(r => [...r.at, r.selector]), [], "the empty list takes no room, in a narrow window too");
  });

  test("an open walkthrough page does the same, and keeps the words of a form", async () => {
    const round = { item: "N1", round: 1, head: "abc1234", title: "Adds one", owner: "D", worker: "W", base: "main", branch: "b", kind: "behaviour", purpose: { why: "W.", after: "A.", spec: [], notHere: [] }, files: [], review: [], qa: [] };
    const opened = async (prepare = "", { skill = "/copies/0.1.1/hub", lang = "en", live = { walkHash: "00000000", syncVersion: NEW }, kept = {}, shows = OLD } = {}) => {
      const box = () => ({ innerHTML: "", hidden: false, offsetHeight: 60, dataset: {}, style: {}, contains: () => false, querySelector: () => null, querySelectorAll: () => [] }), parts = { reviewDock: box(), composer: { ...box(), open: false } }, loads = [];
      const p = await draw(`${root}skills/hub/templates/walkthrough.html`, { search: "?w=N1-w1", parts, early: () => `document.currentScript = { textContent: "this page" }; const tab = ${JSON.stringify(kept)}, went = []; sessionStorage = { getItem: k => tab[k] ?? null, setItem: (k, v) => { tab[k] = v; }, removeItem: k => delete tab[k] }; scrollY = 700; scrollTo = o => went.push(o.top); document.querySelector = q => q === "#vc a span" ? { textContent: "PREVIEW ${shows}" } : null;`, more: { "walkthroughs/N1-w1.js": ["HUB_WALK", round] },
        state: { lang, skill, lanes: [{ name: "L", countsAsPr: true, items: [{ id: "N1", title: "T", status: "walk", head: "abc1234", walkthrough: "N1-w1", reviewedDiff: "aa", branch: "b", base: "main" }] }] }, fetch: () => ({ ok: true, status: 200, json: async () => ({ mail: [], ready: true, canOpen: true, level: "low" }) }) });
      p.ctx.location.reload = () => loads.push(1);
      if (prepare) p.run(prepare);
      p.set({ live }), await p.tick(), await p.tick();
      const n = loads.length, offers = /data-load/.test(parts.reviewDock.innerHTML);
      if (offers) p.press({ button: { dataset: { load: "" }, closest: () => null } });
      return [n, offers, loads.length - n, parts.reviewDock.innerHTML, p.run("tab"), [...p.run("went")]];
    };
    assert.equal((await opened())[0], 1, "once, not at each reading");
    for (const begun of ['kept.set("a", { words: "not sent", aim: "" })', "composer.open = true", "sending = true"]) assert.deepEqual((await opened(begun)).slice(0, 3), [0, true, 1], begun);
    for (const [lang, word] of [["en", /drops the words you have not sent.*>Load the new page</s], ["ko", /아직 보내지 않은 글은 사라집니다.*>새 화면 열기</s]]) assert.match((await opened('kept.set("a", { words: "not sent", aim: "" })', { lang }))[3].replace(/title="[^"]*"/g, ""), word, lang);
    // The reader stays where they read: what the old page kept for the new one is used once.
    const same = { walkHash: fnv("this page"), syncVersion: NEW }, tab = await opened("", { live: same, shows: NEW, kept: { ...(await opened())[4] } });
    assert.deepEqual([tab[0], tab[5]], [0, [700]], "at its place again"), assert.deepEqual((await opened("", { live: same, shows: NEW, kept: { ...tab[4] } }))[5], [], "and not at each load");
    assert.deepEqual((await opened("", { live: same })).slice(0, 2), [1, true], "the same script in a newer version"), assert.deepEqual((await opened("sending = true", { live: same })).slice(0, 2), [0, true]);
    for (const live of [same, { ...same, walkHash: "00000000" }]) assert.deepEqual((await opened("", { skill: "/copies/0.1.0/hub", live })).slice(0, 3), [0, true, 1], "a swap that has not ended, and a copy that is lost: only offered");
    const was = "/copies/0.1.0/hub", back = { skill: was, shows: NEW, live: { ...same, syncVersion: OLD } }, once = await opened("", back);
    assert.deepEqual(once.slice(0, 2), [1, true], "a swap that was taken back"), assert.equal((await opened("", { ...back, kept: once[4] }))[0], 0, "one try");
    for (const [why, o] of [["a hub without a copy: as before", { skill: null }], ["nor for a newer version", { skill: null, live: same }], ["the sync of this version", { skill: was, live: { ...same, syncVersion: OLD } }], ["a sync that says nothing of it", { live: {} }]]) assert.deepEqual((await opened("", o)).slice(0, 2), [0, false], why);
  });
});
