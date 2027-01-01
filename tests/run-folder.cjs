"use strict";
// Not a test: git-env.cjs loads this in the process that runs a test file. Everything that process and its children make in the
// temp folder stands in one folder, <temp folder>/vera-tests/<process id>-<when the process began>, which goes at its end. A
// signal, SIGKILL above all, leaves no time for that, and what watches the test from outside can be ended with it. So each run
// that starts takes back what a dead one left: the processes that work in its folder or name it, and then the folder.
// This ends processes and removes folders on a computer that others use too. So what it cannot read or judge, it leaves:
// - a run is dead once no process has its id, or the one that has it began later: ids are used again;
// - a process is of a dead run when it began after the run, its parents up to process 1 did too, and it works in the folder or
//   its command names it. It is looked at once more, by id, start and command, right before its signal;
// - a folder stays while another process works in it or names it, and nothing outside vera-tests is looked at.
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const SLACK = 2000; // ps gives whole seconds
const YOUNG = 600000; // a run that began since is taken to live while a process has its id: that asks no other program
const PATIENCE = 10000; // for what was ended to be gone; the next run goes on after that
const env = { ...process.env, LC_ALL: "C", TZ: "UTC" }; // as it was before a test changed it
const wait = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const ask = (program, ...args) => { const r = spawnSync(program, args, { env, encoding: "utf8", maxBuffer: 1 << 28, stdio: ["ignore", "pipe", "ignore"] }); return r.error ? "" : r.stdout; };

// The user's own processes, or the one with an id, by id. None: ps said nothing.
function processes(...which) {
  const rows = ask("ps", ...which, "-ww", "-o", "pid=,ppid=,lstart=,command=").matchAll(/^ *(\d+) +(\d+) +\w+ +(\w+ +\d+ [\d:]+ \d+) +(.*)$/gm);
  return new Map([...rows].map(([, pid, parent, began, command]) => [Number(pid), { parent: Number(parent), began: Date.parse(`${began} UTC`), command }]));
}

function lives({ pid, began }, now) {
  try { process.kill(pid, 0); } catch (e) { if (e.code === "ESRCH") return false; }
  if (now - began < YOUNG) return true;
  const p = processes("-p", String(pid)).get(pid);
  return !p || p.began <= began + SLACK;
}

// Who works in the folder of a run or names it: `of` the run, and how many others. `deep`: where a process works is asked too.
function around({ folder, began }, own, deep) {
  const all = processes("-x"), names = [folder, fs.realpathSync(folder)].map(name => new RegExp(`(?<![\\w./-])${name.replace(/[^\w/]/g, "\\$&")}(?![\\w.-])`));
  const cwds = deep && all.size ? ask("lsof", "-w", "-a", "-u", String(process.getuid?.()), "-d", "cwd", "-Fn") : "";
  if (!all.size || (deep && !cwds)) return null;
  const inside = new Set([...cwds.matchAll(/^p(\d+)\n(?:f.*\n)?n(.*)$/gm)].filter(([, , cwd]) => names.some(name => name.test(cwd))).map(([, pid]) => Number(pid)));
  const since = p => p && p.began >= began - SLACK, near = [...all].filter(([pid, p]) => pid !== process.pid && (inside.has(pid) || names.some(name => name.test(p.command))));
  const of = near.filter(([, p]) => { for (; since(p); p = all.get(p.parent)) if (p.parent === 1 || p.parent === own) return true; return false; });
  return { of, others: near.length - of.length };
}

// Ends the processes of a run. True once none is left and no other one stands in the way of the folder; null where it could not look.
function endAll(run, own, deep) {
  for (const end = Date.now() + PATIENCE; Date.now() < end; wait(25)) {
    const found = around(run, own, deep);
    if (!found || !found.of.length) return found && !found.others;
    for (const [pid, { began, command }] of found.of) {
      const now = processes("-p", String(pid)).get(pid);
      if (now && now.began === began && now.command === command) try { process.kill(pid, "SIGKILL"); } catch { /* it ended by itself */ }
    }
  }
  return false;
}

// A folder that a test locked is opened first. Another run may remove the same one at this moment: then it is gone, or the next look finds it gone.
function remove(folder) {
  const open = dir => { fs.chmodSync(dir, 0o700); for (const e of fs.readdirSync(dir, { withFileTypes: true })) if (e.isDirectory()) open(path.join(dir, e.name)); };
  for (let k = 0; k < 20 && fs.existsSync(folder); k++) {
    if (k) { wait(25); try { open(folder); } catch { /* the removal says whether it matters */ } }
    try { fs.rmSync(folder, { recursive: true, force: true }); } catch { /* again */ }
  }
  try { fs.rmdirSync(path.dirname(folder)); } catch { /* another run has its folder there */ }
}

function takeBack(root, now = Date.now()) {
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    const [, pid, began] = (entry.isDirectory() && /^([1-9]\d*)-([0-9a-z]+)$/.exec(entry.name)) || [];
    const run = { folder: path.join(root, entry.name), pid: Number(pid), began: parseInt(began, 36) };
    try { if (pid && !lives(run, now) && endAll(run, 1, true) === true) remove(run.folder); } catch { /* the next run looks again */ }
  }
}

function begin() {
  const root = path.join(os.tmpdir(), "vera-tests"), began = Math.floor(performance.timeOrigin), folder = path.join(root, `${process.pid}-${began.toString(36)}`);
  // A run that ends takes the empty vera-tests away, maybe between the making of the two.
  for (let k = 0; ; k++) try { fs.mkdirSync(folder, { recursive: true, mode: 0o700 }); break; } catch (e) { if (k > 20) throw e; }
  const at = fs.lstatSync(root);
  if (!at.isDirectory() || (process.getuid && at.uid !== process.getuid())) throw Error(`${root} is no folder of this user: remove it, or give the tests another TMPDIR`);
  for (const name of process.platform === "win32" ? ["TEMP", "TMP"] : ["TMPDIR"]) process.env[name] = folder;
  process.env.VERA_TEST_RUN = folder;
  takeBack(root);
  process.on("exit", () => {
    // Tests that cleaned up leave it empty: then only a process that names it is looked for. Where nothing can be asked, it goes all the same.
    try { if (endAll({ folder, began }, process.pid, fs.readdirSync(folder).length > 0) !== false) remove(folder); } catch { /* the next run looks again */ }
  });
}

module.exports = { begin, takeBack };
