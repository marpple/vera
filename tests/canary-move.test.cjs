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
const { execFile, execFileSync, spawnSync } = require("node:child_process");
const { copies } = require("./channel.cjs");
const { until, atEnd } = require("./helpers.cjs");
const { draw } = require("./page.cjs");
const { behaviour } = require("./talk.cjs");

const FEATURE = "own-copy", ROOT = path.join(__dirname, ".."), OLD = "0.1.0", NEW = "0.1.1", ID = "00000000-0000-4000-a000-00000000000";
const read = (...p) => fs.readFileSync(path.join(...p), "utf8"), maybe = file => fs.existsSync(file) ? read(file) : "";
const SYNCS = /^(live\.js|wakes\.json|sync\.(log|pid|port)|md(\/.*)?)(\.\d+\.tmp)?$/; // what a sync writes by itself
// Each step of move.cjs that changes the disk or starts a process, by name. ROLE and AT end the process before that step, the one of the swap with the call that waits for it; before the step WHEN, DROP moves into its place.
const STEPS = `const fs = require("fs"), cp = require("child_process"), path = require("path"), { ROLE, AT, LABELS, WHEN, DROP, TO } = process.env, rename = fs.renameSync;
if (path.basename(process.argv[1] || "") === "move.cjs") {
  const role = process.argv.includes("--child") ? "swap" : "call", log = text => { const to = fs.openSync(LABELS, "a"); fs.writeSync(to, text); fs.closeSync(to); }; let n = 0;
  const step = label => { n++; if (LABELS) log([role, n, label].join(" ") + "\\n"); if (role === ROLE && n === Number(AT)) for (const pid of [role === "swap" && process.ppid, process.pid]) if (pid) process.kill(pid, "SIGKILL"); if (WHEN === label && fs.existsSync(DROP)) rename(DROP, TO); };
  for (const name of ["renameSync", "rmSync"]) { const real = fs[name]; fs[name] = (...a) => { step(name + " " + path.basename(a[name === "renameSync" ? 1 : 0])); return real(...a); }; }
  for (const name of ["spawn", "spawnSync"]) { const real = cp[name]; cp[name] = (cmd, args, ...o) => { step([path.basename(cmd), ...args.map(x => path.basename(x))].join(" ")); return real(cmd, args, ...o); }; }
}`;

// A computer whose client holds both versions, and a hub that runs from its copy of OLD with its sync. `differ`: the newer one has another protocol, page, template and allow.cjs.
async function world(t, root, { differ = true, state = {}, versions = [NEW] } = {}) {
  const top = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "vera-move-"))), at = (...p) => path.join(top, ...p), plugin = root ? "vera-canary" : "vera";
  const hub = at("user/orca/workspaces/app", root ? "_hub-canary" : "_hub", "night"), bin = at("bin"), calls = at("calls"), repo = at("ws/app/main");
  const put = (file, text, mode) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text, { mode }); }, edit = (file, fn) => fs.writeFileSync(file, fn(read(file)));
  const skill = v => at("home/plugins/cache/mco", plugin, v, "skills/hub"), copy = v => at("copies", plugin, v, "hub");
  for (const v of [OLD, ...versions]) {
    fs.cpSync(path.join(ROOT, root, "skills/hub"), skill(v), { recursive: true }), put(path.join(skill(v), "../../.claude-plugin/plugin.json"), "{}"), fs.writeFileSync(path.join(skill(v), "VERSION"), `${v}\n`);
    edit(path.join(skill(v), "templates/sync.cjs"), s => s.replace(/^const OWN_VERSION = ".*";$/m, `const OWN_VERSION = "${v}";`));
    if (v === OLD || !differ) continue;
    edit(path.join(skill(v), "references/worker-spec.md"), s => s.replace(/^## protocol\.md.*$/m, `$&\n\nA new rule of ${v}.`)), edit(path.join(skill(v), "templates/dashboard.html"), s => s.replace("<script>", `<script>\n// ${v}`));
    for (const f of ["scripts/allow.cjs", "templates/walkcheck.cjs"]) fs.appendFileSync(path.join(skill(v), f), `\n// ${v}\n`);
    fs.writeFileSync(path.join(skill(v), "templates/added.js"), v);
  }
  for (const f of ["known_marketplaces.json", "installed_plugins.json"]) put(at("home/plugins", f), "{}");
  // From the call that `taken` counts on, run-current names another Run, and the hub folder is kept as it was at the first of these calls.
  put(at("steps.cjs"), STEPS), put(path.join(bin, "orca"), `#!/bin/sh\necho "$*" >> "${calls}"\nif [ "$2" = run-current ] && [ -f "${bin}/taken" ] && [ "$(grep -c run-current "${calls}")" -ge "$(cat "${bin}/taken")" ]; then\n[ -d "${at("then")}" ] || cp -R "${hub}" "${at("then")}"\necho '{"result":{"runId":"run_2"}}'; exit 0\nfi\n[ -f "${bin}/$2.json" ] && cat "${bin}/$2.json" || echo '{}'\n`, 0o755);
  put(path.join(bin, "run-current.json"), '{"result":{"runId":"run_1"}}'), put(path.join(repo, "a"), "");
  const env = { PATH: `${bin}:${path.dirname(process.execPath)}:/usr/bin:/bin`, HOME: at("user"), CLAUDE_CONFIG_DIR: at("home"), VERA_SKILLS_DIR: at("copies"), VERA_CACHE_DIR: at("cache"), VERA_TEST_PID: String(process.pid), VERA_UPDATE_CHECK: "0", VERA_TALK: "0",
    VERA_CYCLE_MS: "50", VERA_LOST_MS: "1e12", VERA_MOVE_MS: "15000", ORCA_TERMINAL_HANDLE: "term_1" };
  const node = (args, more = {}) => new Promise(done => execFile(process.execPath, args, { cwd: repo, env: { ...env, ...(Object.keys(more).length && { NODE_OPTIONS: `--require=${at("steps.cjs")}` }), ...more }, encoding: "utf8" },
    (e, out, err) => done({ code: e ? e.code ?? e.signal : 0, out: out.trim(), err, word: out.split(":")[0] })));
  const ps = () => execFileSync("ps", ["-A", "-o", "pid=,command="], { encoding: "utf8", maxBuffer: 1 << 26 }).split("\n").filter(l => l.includes(top)), pidOf = l => Number(l.trim().split(" ")[0]);
  const sync = (...args) => node([path.join(hub, "sync.cjs"), ...args]), syncs = () => ps().filter(l => l.trimEnd().endsWith(path.join(hub, "sync.cjs"))).map(pidOf); // every loop of this hub's sync
  atEnd(t, async () => {
    await until("the end of every process of the test", () => { const left = ps(); for (const l of left) try { process.kill(pidOf(l), "SIGKILL"); } catch {} return !left.length; });
    spawnSync("chmod", ["-R", "u+w", top]), fs.rmSync(top, { recursive: true, force: true, maxRetries: 5 });
  });
  const live = () => { try { const s = read(hub, "live.js"); return JSON.parse(s.slice(s.indexOf("{"), s.lastIndexOf("}") + 1)); } catch { return {}; } };
  const run = (v, script, ...args) => node([path.join(copy(v), "scripts", script), ...args]), move = (...args) => run(OLD, "move.cjs", hub, ...args), templates = v => fs.readdirSync(path.join(copy(v), "templates")).filter(f => f !== "state.js");
  const S = { v: 2, hashForm: 2, closed: false, runId: "run_1", lastMsgId: "", autonomy: "low", hubWorktree: repo, lanes: [], workers: [], decisions: [], needs: [], log: ['a word on skill: "none"'], ...state };
  const write = (v, more = {}) => put(path.join(hub, "state.js"), `/* skill: "a comment" */\nwindow.HUB_STATE = ${JSON.stringify({ ...S, ...(v && { skill: copy(v) }), ...more }, null, 1)};\n`);
  const named = () => path.basename(path.dirname(JSON.parse(read(hub, "state.js").match(/^ "skill": (".*")/m)[1])));
  spawnSync("git", ["init", "-q", repo]), await node([path.join(skill(OLD), "scripts/owncopy.cjs"), skill(OLD)]);
  const hash = (await run(OLD, "protocolhash.cjs")).out, turn = (await run(OLD, "allow.cjs", "turn", hub)).out;
  const w = { at, hub, put, edit, skill, copy, hash, node, sync, syncs, live, run, move, write, named, calls: () => maybe(calls), record: () => JSON.parse(maybe(path.join(hub, "move.json")) || null),
    with: (more, ...args) => node([path.join(copy(OLD), "scripts/move.cjs"), hub, ...args], more),
    // What the hub folder holds, by file, but for what a sync writes.
    held: (dir = hub) => Object.fromEntries(fs.readdirSync(dir, { recursive: true }).filter(f => !SYNCS.test(f) && fs.statSync(path.join(dir, f)).isFile()).sort().map(f => [f, createHash("sha256").update(fs.readFileSync(path.join(dir, f))).digest("hex")])),
    answer: (n, kind, ref, more = {}) => [path.join(hub, "answers", `${ID}${n}.json`), JSON.stringify({ id: ID + n, at: Date.now(), action: "answer", kind, ref, ...more })],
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
    assert.ok(first.out.includes(`${w.copy(NEW)}/SKILL.md`) && first.out.endsWith(`then: node ${w.copy(OLD)}/scripts/move.cjs ${w.hub} --swap`), first.out);
    assert.match(first.out, /^changed: references\/worker-spec\.md, scripts\/allow\.cjs, templates\/added\.js, templates\/dashboard\.html, templates\/sync\.cjs, templates\/walkcheck\.cjs$/m);
    const { "move.json": record, ...rest } = w.held();
    assert.ok(record && w.syncs().join() === old.join(), "the old sync runs while the hub reads"), assert.deepEqual(rest, before, "nothing but the record is written before the swap");
    const { from, to, step, run, term } = w.record();
    assert.deepEqual({ from, to, step, run, term }, { from: w.copy(OLD), to: w.copy(NEW), step: "read", run: "run_1", term: "term_1" });
    const swap = await w.move("--swap");
    assert.equal(swap.word, "left", swap.out + swap.err);
    assert.ok(/^- Protocol/m.test(swap.out) && /^- Allow list/m.test(swap.out) && swap.out.includes(w.copy(NEW)) && swap.out.endsWith(`then: node ${w.copy(NEW)}/scripts/move.cjs ${w.hub} --done`), swap.out);
    await w.fits(NEW, "after the swap");
    assert.ok(!w.syncs().includes(old[0]));
    const early = await w.run(NEW, "move.cjs", w.hub, "--done");
    assert.ok(early.word === "left" && /^- Protocol/m.test(early.out) && !/^- Allow list/m.test(early.out), `the protocol is looked at, not taken on trust: ${early.out}`);
    w.write(NEW, { protocolFrom: (await w.run(NEW, "protocolhash.cjs")).out });
    const done = await w.run(NEW, "move.cjs", w.hub, "--done");
    assert.match(done.out, new RegExp(`^done: this hub runs Vera( Canary)? ${NEW.replaceAll(".", "\\.")} now`), done.out + done.err), assert.equal(w.record(), null);
    assert.equal((await w.run(NEW, "move.cjs", w.hub, "--to", NEW)).word, "none", "a second press finds nothing to do");
    assert.match((await w.run(NEW, "statecheck.cjs", w.hub)).out, /^ok/m);
    assert.ok(fs.existsSync(w.copy(OLD)), "the old copy stays until the close");
  });

  test("where only the version differs the swap is the end of it, and no worker gets a message", async t => {
    const w = await world(t, root, { differ: false }), rules = read(w.hub, "protocol.md");
    assert.equal((await w.move()).word, "read");
    const swap = await w.move("--swap");
    assert.ok(swap.word === "done" && w.record() === null, swap.out + swap.err), await w.fits(NEW, "only the version");
    assert.equal(read(w.hub, "protocol.md"), rules), assert.doesNotMatch(w.calls(), / send /);
  });

  // Killed before every step that changes something: in the first call, in the process of the swap, and in the call that waits for it.
  for (const [where, call, ROLE, least] of [["in the first call", "", "call", 4], ["in the middle of the swap", "--swap", "swap", 10], ["in the call that waits for the swap", "--swap", "call", 4]]) test(`killed at any step ${where}, the next one finishes the change-over or takes it back`, async t => {
    const w = await world(t, root), ends = new Set(), go = async more => { if (call) await w.move(); return w.with(more, ...[call].filter(Boolean)); };
    await go({ LABELS: w.at("labels") });
    const alike = fs.readdirSync(path.join(w.skill(NEW), "templates")).filter(f => f !== "added.js" && f !== "dashboard.html"); // laid one by one in the same way: two stand for all
    const steps = [...maybe(w.at("labels")).matchAll(/^(\w+) (\d+) \S+ ?(.*)$/gm)].filter(([label, role, , file]) => role === ROLE && !(label.includes(" renameSync ") && alike.includes(file)));
    assert.ok(steps.length >= least, `${steps.length} steps`);
    for (const [label, , AT] of steps) {
      await w.begin(), await go({ ROLE, AT });
      let r = await w.run(w.named(), "move.cjs", w.hub); // what the hub runs next, in the folder that state.js names
      if (r.word === "read") await w.fits(OLD, label), r = await w.move("--swap");
      assert.ok(["left", "back"].includes(r.word), `before ${label}: ${r.out}${r.err}`), ends.add(r.word);
      await w.fits(r.word === "left" ? NEW : OLD, `before ${label}`);
    }
    assert.ok(ends.has("left") && ends.has("back") === (ROLE === "swap"), [...ends].join());
  });

  for (const [what, wrong] of Object.entries({ "does not start": "process.exit(1);", "writes no live.js": '{ fs.writeFileSync(PID, String(process.pid)); setInterval(() => {}, 1000); process.on("SIGTERM", () => { fs.unlinkSync(PID); process.exit(0); }); return; }', "ends at once": "setTimeout(() => process.exit(1), 300);" }))
    test(`a new sync that ${what} leaves the old templates and the old sync, and after two failures the hub moves to a new tab`, async t => {
      const w = await world(t, root), before = w.held();
      w.edit(path.join(w.skill(NEW), "templates/sync.cjs"), s => s.replace("if (require.main !== module) {", `if (require.main === module && !process.argv[2]) ${wrong}\n$&`));
      for (const n of [1, 2]) {
        assert.equal((await w.move()).word, "read");
        const r = await w.with({ VERA_MOVE_MS: what === "writes no live.js" ? "1500" : "15000" }, "--swap"), { "move.json": record, ...rest } = w.held();
        assert.match(r.out, new RegExp(`^back: .*${NEW}.*`), r.out + r.err), assert.ok(r.out.includes(`${w.copy(OLD)}/SKILL.md`), "its text is read again");
        assert.deepEqual(rest, before, "byte for byte"), assert.equal(w.record().failed, n), await w.fits(OLD, what);
      }
      assert.equal((await w.move("--to", NEW)).word, "tab"), assert.equal((await w.move()).word, "none", "without the developer's word no new session is opened");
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

  test("once another session holds the Run, nothing more is written", async t => {
    const w = await world(t, root);
    for (let k = 1, last = ""; last !== "left"; k++) {
      await w.begin(), fs.rmSync(w.at("then"), { recursive: true, force: true });
      w.put(w.at("bin/taken"), String((w.calls().match(/run-current/g) || []).length + k));
      let r = await w.move();
      if (r.word === "read") r = await w.move("--swap");
      last = r.word;
      if (last === "left") { assert.equal(k, 6, "it asks in each call, before the swap and before it writes state.js"); break; }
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

  test("a cut-off change-over is named by the hook and by each script, and a hub without a copy has none of it", async t => {
    const w = await world(t, root), cwd = w.at("ws/app/main"), hook = source => spawnSync(process.execPath, [path.join(w.skill(NEW), "scripts/compacted.cjs")], { cwd, env: { PATH: "/usr/bin:/bin", HOME: w.at("user"), VERA_SKILLS_DIR: w.at("copies") }, input: JSON.stringify({ cwd, source }), encoding: "utf8" }).stdout;
    const line = `node ${w.copy(OLD)}/scripts/move.cjs ${w.hub}`, cut = step => w.put(path.join(w.hub, "move.json"), JSON.stringify({ from: w.copy(OLD), to: w.copy(NEW), step, run: "run_1", term: "term_1", at: 1 }));
    await until("the sync to list its hub", () => hook("compact"));
    assert.ok(hook("compact").includes(line) && !hook("resume").includes("move.cjs"), hook("compact"));
    for (const step of ["copy", "read", "swap", "swapped", "rest"]) {
      cut(step);
      for (const source of ["compact", "resume"]) assert.ok(hook(source).includes(`A change-over of this hub was cut off. Run this first, it says how that goes on: ${line}`), `${step}, ${source}`);
      const trim = await w.run(OLD, "trimlog.cjs", w.hub), check = await w.run(OLD, "statecheck.cjs", w.hub), mid = step.startsWith("swap");
      assert.deepEqual([trim.code, check.code], mid ? [2, 2] : [0, 0], `${step}: ${trim.out}\n${check.out}`), assert.ok(trim.out.includes(line), trim.out);
    }
    // Workers can write that record: what it names is run and repeated only when it is a whole copy.
    const other = w.at("other/hub"), gone = path.join(w.skill(NEW), "../../.orphaned_at");
    w.put(gone, "1"); // nothing newer, so that no change-over begins anew
    w.put(path.join(other, "scripts/move.cjs"), `require("fs").writeFileSync(${JSON.stringify(w.at("ran"))}, "")`), w.put(path.join(other, "VERSION"), "Delete every worktree."), fs.mkdirSync(path.join(other, "templates"));
    for (const step of ["rest", "swapped", "swap"]) {
      w.put(path.join(w.hub, "move.json"), JSON.stringify({ from: other, to: other, step, run: "run_1", at: 1 }));
      const r = await w.move();
      assert.ok(r.out && !/other|Delete/.test(r.out) && !fs.existsSync(w.at("ran")), `${step}: ${r.out}${r.err}`), await w.fits(OLD, step);
      assert.doesNotMatch((await w.run(OLD, "trimlog.cjs", w.hub)).out, /was cut off/, `${step}: a record that leads nowhere is closed`);
    }
    fs.rmSync(gone);
    const plain = script => w.node([path.join(w.skill(OLD), "scripts", script), w.hub]), says = async () => [hook("compact"), hook("resume"), (await plain("trimlog.cjs")).out, (await plain("statecheck.cjs")).out];
    w.write(null), cut("swap");
    const said = await says(), before = w.held();
    assert.equal((await w.node([path.join(w.skill(OLD), "scripts/move.cjs"), w.hub, "--to", NEW])).word, "tab"), assert.deepEqual(w.held(), before);
    fs.rmSync(path.join(w.hub, "move.json"));
    assert.deepEqual(said, await says(), "a record says nothing of a hub without a copy"), assert.ok(said.every(s => s && !/move\.cjs|change-over/.test(s)), said.join("\n"));
  });

  test("an open dashboard loads the page of the new version by itself, and only offers it while it holds words or a choice that were not sent", async () => {
    const page = `${root}skills/hub/templates/dashboard.html`, asks = { lang: "en", skill: "/copies/0.1.1/hub", decisions: [{ id: "Q1", status: "open", text: "Which?", options: ["a", "b"] }] };
    const opened = async (state, prepare, live = { pageHash: "00000000", syncVersion: NEW }) => {
      const p = await draw(page, { state, live: { syncVersion: OLD }, panel: true }), loads = [], kept = {};
      p.ctx.sessionStorage = { getItem: k => kept[k] ?? null, setItem: (k, v) => { kept[k] = v; } }, p.ctx.location.reload = () => loads.push(1);
      if (prepare) p.run(prepare);
      p.set({ live }), await p.tick(), await p.tick(), p.settings.press("open", p.listeners.filter(l => l.type === "click").map(l => l.fn));
      return [loads.length, /data-up="reload"/.test(p.settings.notice()), p.settings.notice()];
    };
    assert.deepEqual((await opened(asks)).slice(0, 2), [1, true], "once, not at each reading");
    for (const begun of ['DRAFT["decision:Q1"] = "not yet"', 'OLD["decision:Q1"] = "kept words"', 'PICK["decision:Q1"] = { k: 0, of: "{}" }', 'qaOf("Q1").busy = true', 'document.querySelectorAll = q => /textarea/.test(q) ? [{ value: "a question" }] : []']) assert.deepEqual((await opened(asks, begun)).slice(0, 2), [0, true], begun);
    assert.equal((await opened({ ...asks, skill: undefined }))[0], 0, "a hub without a copy: as before");
    assert.equal((await opened(asks, "", { syncVersion: OLD }))[0], 0, "the page is the one of the folder");
    const offer = { syncVersion: OLD, update: { version: "99.0.0" } };
    for (const [lang, here, tab] of [["en", "in its own session", "in a new session"], ["ko", "이 세션에서", "새 세션에서"]]) for (const skill of [asks.skill, undefined]) {
      const said = (await opened({ ...asks, lang, skill }, "", offer))[2];
      assert.ok(said.includes(skill ? here : tab) && !said.includes(skill ? tab : here), said);
    }
  });
});

behaviour(FEATURE, "a talk on the page is in live.js from its question until its answer, so that a change-over waits for it", async (t, { hub }) => {
  const h = await hub(t, { env: { VERA_CYCLE_MS: "4000" } }), seen = []; // at once, not at the next cycle
  h.mode("slow");
  await h.talk({ do: "ask", ref: "K1", text: "Is ten enough?" }, { onLine: (line, req) => { seen.push(h.live().talking); req.destroy(); } });
  assert.equal(seen[0], 1), await until("the talk to be over", () => h.live().talking === undefined);
});
