"use strict";
// Keeps true: ceiling.cjs says how many workers this machine carries and what set the number: half the cores as before (2 to 4),
// fewer when the memory that is available or the workers of other open hubs leave less room, never under 1, and a number the
// developer named as it is. The readings of the machine are given from outside: a file loaded before the script replaces the
// cores, the platform, os.freemem() and /proc/meminfo, and a `vm_stat` first on PATH prints what macOS prints. The home folder
// and the workspaces are the test's own, so no hub of this machine is counted.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const GB = 2 ** 30, PAGE = 16384, MIN = 60000, DAY = 24 * 60 * MIN;
// What vm_stat prints for `gb` available as Activity Monitor counts it. A tenth is free, 1 GB purgeable, the rest files. Beside them
// stand 6 GB of inactive pages, in part the files again: whoever adds those reads too much, and whoever takes the free ones too little.
const vmStat = gb => { const n = g => Math.round(g * GB / PAGE); return `Mach Virtual Memory Statistics: (page size of ${PAGE} bytes)
Pages free:                               ${n(gb / 10)}.
Pages active:                             ${n(8)}.
Pages inactive:                           ${n(6)}.
Pages speculative:                        ${n(0.2)}.
Pages wired down:                         ${n(3)}.
Pages purgeable:                          ${n(1)}.
"Translation faults":                    61614060084.
File-backed pages:                        ${n(gb * 9 / 10 - 1)}.
Anonymous pages:                          ${n(9)}.
Pages occupied by compressor:             ${n(6)}.
`; };

for (const [channel, folder] of [["Stable", "skills/hub"], ["Canary", "canary/skills/hub"]]) {
  const SCRIPT = path.join(__dirname, "..", folder, "scripts", "ceiling.cjs");

  function machine(t) {
    const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "ceiling-")));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const m = { root, home: path.join(root, "home"), bin: path.join(root, "bin"), hub: path.join(root, "work spaces", "app", "_hub", "mine") };
    for (const d of [m.home, m.bin, m.hub]) fs.mkdirSync(d, { recursive: true });
    const stub = path.join(root, "stub.cjs");
    fs.writeFileSync(stub, `const os = require("node:os"), fs = require("node:fs"), r = JSON.parse(process.env.READINGS), read = fs.readFileSync;
os.cpus = () => Array(r.cores).fill({});
os.freemem = () => ${GB / 4};
Object.defineProperty(process, "platform", { value: r.platform });
fs.readFileSync = (f, ...a) => { if (f !== "/proc/meminfo") return read(f, ...a); if (r.meminfo === null) throw Object.assign(Error("no"), { code: "ENOENT" }); return r.meminfo; };\n`);
    // gb: what vm_stat gives; vm: its text as it is, or null for a vm_stat that fails.
    m.run = ({ cores = 12, gb = 32, vm = vmStat(gb), platform = "darwin", meminfo = null, args = [m.hub] } = {}) => {
      fs.writeFileSync(path.join(m.bin, "vm_stat"), vm === null ? "#!/bin/sh\nexit 1\n" : `#!/bin/sh\ncat <<'EOF'\n${vm}EOF\n`, { mode: 0o755 });
      const r = spawnSync(process.execPath, ["-r", stub, SCRIPT, ...args], { encoding: "utf8", timeout: 20000, cwd: root,
        env: { ...process.env, HOME: m.home, PATH: m.bin + path.delimiter + process.env.PATH, READINGS: JSON.stringify({ cores, platform, meminfo }) } });
      return { code: r.status, out: r.stdout, err: r.stderr };
    };
    // Another hub: its state.js, and the live.js its sync wrote `ago` ms ago, with each item's worker last seen at work `seen` ms ago.
    m.other = (dir, { items = ["A1", "A2", "A3"], tone = "active", closed = false, ago = 0, seen = 0, state, live = {} } = {}) => {
      const at = ms => new Date(Date.now() - ms).toISOString();
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, "state.js"), state ?? `window.HUB_STATE = ${JSON.stringify({ v: 2, closed, workers: items.map(item => ({ item, tone })) })};\n`);
      fs.writeFileSync(path.join(dir, "live.js"), `window.HUB_LIVE = ${JSON.stringify({ at: at(ago), workers: Object.fromEntries(items.map(i => [i, { at: at(seen), state: "working" }])), discovered: {}, ...live })};\n`);
    };
    m.beside = (name = "theirs", repo = "other") => path.join(root, "work spaces", repo, "_hub", name);
    return m;
  }

  test(`${channel}: with enough memory and no other hub the ceiling is the number of the cores, as before`, t => {
    const m = machine(t);
    for (const [cores, n] of [[2, 2], [4, 2], [8, 4], [12, 4], [24, 4]])
      assert.deepEqual(m.run({ cores }), { code: 0, out: `ceiling: ${n}; set by the cores: half of ${cores} cores, at least 2 and at most 4\n`, err: "" }, `${cores} cores`);
  });

  test(`${channel}: the memory that is available decides when it carries fewer workers than the cores, and the line says how much`, t => {
    const m = machine(t), why = gb => `; set by the memory: ${gb} GB of memory are free, of which 3 GB stay for the hub and the developer, and a worker takes 1 GB\n`;
    assert.equal(m.run({ gb: 5 }).out, "ceiling: 2" + why(5));
    assert.equal(m.run({ gb: 5.97 }).out, "ceiling: 2" + why(5.9), "the line never names more than it counted");
    assert.equal(m.run({ gb: 6.5 }).out, "ceiling: 3" + why(6.5));
    assert.match(m.run({ gb: 7.1 }).out, /^ceiling: 4; set by the cores: /, "the free pages alone would be 0.7 GB, and os.freemem() says 0.25");
    // Linux gives the same number itself.
    const linux = kb => m.run({ platform: "linux", meminfo: `MemTotal:       16000000 kB\nMemFree:          300000 kB\nMemAvailable:   ${kb} kB\n` }).out;
    assert.equal(linux(5 * 1024 * 1024), "ceiling: 2" + why(5));
    assert.match(linux(12 * 1024 * 1024), /^ceiling: 4; set by the cores: /);
  });

  test(`${channel}: the ceiling is never under 1`, t => {
    const m = machine(t);
    for (const gb of [3.5, 2]) assert.match(m.run({ gb }).out, /^ceiling: 1; set by the memory: /, `${gb} GB`);
    m.other(m.beside(), { items: ["A1", "A2", "A3", "A4", "A5", "A6", "A7"] });
    assert.match(m.run({ cores: 12 }).out, /^ceiling: 1; set by the other hubs: 7 workers are at work in 1 other hub, and 12 cores carry 6\n/);
  });

  test(`${channel}: a reading of the memory that fails decides nothing, and the line says so`, t => {
    const m = machine(t), line = "ceiling: 4; set by the cores: half of 12 cores, at least 2 and at most 4; the memory could not be read and decides nothing\n";
    for (const [what, o] of Object.entries({ "vm_stat fails": { vm: null }, "it prints something else": { vm: "hello\n" }, "a field is missing": { vm: vmStat(5).replace(/File-backed.*\n/, "") },
      "no /proc/meminfo": { platform: "linux" }, "no MemAvailable": { platform: "linux", meminfo: "MemFree: 300000 kB\n" }, "another system": { platform: "aix" } }))
      assert.deepEqual(m.run(o), { code: 0, out: line, err: "" }, what);
  });

  test(`${channel}: the workers at work in other open hubs count, of any repository and channel, and of the Claude app`, t => {
    const m = machine(t), why = (n, hubs, cores) => `; set by the other hubs: ${n} workers are at work in ${hubs}, and ${cores} cores carry ${cores / 2}\n`;
    m.other(m.beside());
    assert.equal(m.run({ cores: 8 }).out, "ceiling: 1" + why(3, "1 other hub", 8));
    assert.equal(m.run({ cores: 12 }).out, "ceiling: 3" + why(3, "1 other hub", 12));
    assert.match(m.run({ cores: 24 }).out, /^ceiling: 4; set by the cores: /, "half of 24 cores carry 12, and one hub takes 4 at most");
    m.other(path.join(m.root, "work spaces", "app", "_hub-preview", "a"), { items: ["B1"] });
    assert.equal(m.run({ cores: 12 }).out, "ceiling: 2" + why(4, "2 other hubs", 12));
    m.other(path.join(m.home, ".vera", "workspaces", "third", "_hub", "b"), { items: ["C1"] });
    assert.equal(m.run({ cores: 12 }).out, "ceiling: 1" + why(5, "3 other hubs", 12));
    // From a hub of the Claude app, the hubs in Orca's default folder.
    const app = path.join(m.home, ".vera", "workspaces", "third", "_hub", "mine");
    m.other(path.join(m.home, "orca", "workspaces", "fourth", "_hub", "c"), { items: ["D1", "D2"] });
    assert.equal(m.run({ cores: 12, args: [app] }).out, "ceiling: 3" + why(3, "2 other hubs", 12), "C1 beside it and D1, D2 on Orca");
  });

  test(`${channel}: a worker the sync found and state.js does not name yet counts, once`, t => {
    const m = machine(t), at = new Date().toISOString();
    m.other(m.beside(), { items: ["A1"], live: { workers: { A1: { at }, A2: { at } }, discovered: { A2: { dispatch: "ctx_2" } } } });
    assert.match(m.run({ cores: 8 }).out, /^ceiling: 2; set by the other hubs: 2 workers are at work in 1 other hub, /);
  });

  test(`${channel}: a hub that is closed, stopped, left behind or broken holds no place, and neither does this hub or a folder that is no hub`, t => {
    const cases = { closed: { closed: true }, "no sync for six minutes": { ago: 6 * MIN }, "left open for weeks with its sync": { seen: 21 * DAY },
      "workers that wait for a merge": { tone: "support" }, "workers cleaned up": { tone: "done" }, "workers whose workspace is gone": { live: { workers: {} } },
      "a state.js cut off": { state: "window.HUB_STATE = { v: 2, workers: [" }, "a state.js that sets nothing": { state: "" }, "a state.js of other shapes": { state: "window.HUB_STATE = { workers: 3 };" },
      "a live.js of other shapes": { live: { workers: null, discovered: [] } }, "a row that is no object": { state: "window.HUB_STATE = { workers: [null, 1] };" } };
    for (const [what, o] of Object.entries(cases)) {
      const m = machine(t);
      m.other(m.beside(), o);
      assert.deepEqual(m.run({ cores: 8 }), { code: 0, out: "ceiling: 4; set by the cores: half of 8 cores, at least 2 and at most 4\n", err: "" }, what);
    }
    const m = machine(t), them = m.beside();
    m.other(m.hub);
    fs.symlinkSync(m.hub, path.join(path.dirname(m.hub), "mine again"));
    fs.mkdirSync(them, { recursive: true });
    fs.writeFileSync(path.join(them, "state.js"), "window.HUB_STATE = { workers: [{ item: 'A1', tone: 'active' }] };");
    fs.writeFileSync(path.join(path.dirname(them), "notes.project.md"), "Status: open\n");
    m.other(path.join(m.root, "work spaces", "other", "a-worktree", "live"));
    assert.match(m.run({ cores: 8 }).out, /^ceiling: 4; set by the cores: /);
  });

  test(`${channel}: a worker that waited over night still counts`, t => {
    const m = machine(t); m.other(m.beside(), { seen: 14 * 60 * MIN });
    assert.match(m.run({ cores: 8 }).out, /^ceiling: 1; set by the other hubs: /);
  });

  test(`${channel}: a number the developer named is never lowered, and the line says when it is above what the machine carries`, t => {
    const m = machine(t), named = (n, o) => m.run({ ...o, args: [m.hub, "--named", String(n)] }).out;
    assert.equal(named(6, { gb: 5 }), "ceiling: 6; named by the developer, above the 2 this machine carries: 5 GB of memory are free, of which 3 GB stay for the hub and the developer, and a worker takes 1 GB\n");
    assert.equal(named(7, {}), "ceiling: 7; named by the developer, above the 6 this machine carries: half of 12 cores, at least 2\n");
    assert.equal(named(6, { cores: 24 }), "ceiling: 6; named by the developer\n", "4 is the limit of one hub that nobody named a number for, not what 24 cores carry");
    assert.match(named(6, { gb: 8.5 }), /^ceiling: 6; named by the developer, above the 5 this machine carries: 8\.5 GB of memory are free, /, "the reason is the one of the 5");
    for (const n of [1, 2]) assert.equal(named(n, { gb: 5 }), `ceiling: ${n}; named by the developer\n`);
  });

  test(`${channel}: the workers at work in this hub already have their memory, so they add to what it carries`, t => {
    const m = machine(t); m.other(m.hub);
    assert.equal(m.run({ gb: 5, args: [m.hub, "--named", "5"] }).out, "ceiling: 5; named by the developer\n", "3 at work and room for 2 more");
    assert.match(m.run({ gb: 3.5 }).out, /^ceiling: 3; set by the memory: 3\.5 GB of memory are free beside the 3 workers at work here, of which /);
  });

  test(`${channel}: it writes nothing, a wrong call is the usage, and a script that requires it gets the numbers without a line`, t => {
    const m = machine(t), files = () => fs.readdirSync(m.root, { recursive: true }).sort().filter(f => !f.startsWith("bin"));
    m.other(m.beside());
    const before = files();
    assert.deepEqual([m.run({ cores: 8 }).code, files()], [0, before]);
    for (const args of [[], [m.hub, "--named"], [m.hub, "--named", "0"], [m.hub, "--named", "two"], [m.hub, "4"], ["--named", "4"]])
      assert.deepEqual(m.run({ args }), { code: 2, out: "cannot check: usage: node ceiling.cjs <hub folder> [--named <n>]\n", err: "" }, args.join(" "));
    const r = spawnSync(process.execPath, ["-e", `const c = require(${JSON.stringify(SCRIPT)}).ceiling(${JSON.stringify(m.hub)}); console.log(Object.keys(c).join(), Number.isInteger(c.ceiling))`], { encoding: "utf8", env: { ...process.env, HOME: m.home } });
    assert.equal(r.stdout, "ceiling,carries,why,line true\n", r.stderr);
  });
}
