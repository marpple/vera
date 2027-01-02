"use strict";
// Not a test: git-env.cjs loads this in the process that runs a test file. Everything that process and its children make in the
// temp folder stands in one folder, <temp folder>/vera-tests/<process id>-<when the process began>, which goes at its end. A
// signal, SIGKILL above all, leaves no time for that, and what watches the test from outside can be ended with it. So each run
// that starts takes back what a dead one left: the processes that work in its folder or name it, and then the folder.
// This ends processes and removes folders on a computer that others use too. So what it cannot read or judge, it leaves, and the
// folder with it, since that is the only trace of it:
// - a run is dead once no process has its id, or the one that has it began later: ids are used again;
// - a process is of a run when it works in the folder or its command names it, it and its parents began after the run, and they
//   lead to the run itself or to process 1. It is looked at again right before its signal;
// - one that leads to process 1 can be a terminal, an editor or a connection that someone opened in the folder. So the topmost of
//   its parents has to run a script that the tests can have left (`ours`), and to have begun while the run can have lived. Of a run from before the computer's last boot nothing can be left;
// - a folder stays while another process works in it or names it, and nothing outside vera-tests is looked at.
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const SLACK = 2000; // ps gives whole seconds
const YOUNG = 600000; // a run that began since is taken to live while a process has its id: that asks no other program
const PATIENCE = 10000; // for what was ended to be gone; the next run goes on after that
const LONGEST = 3600000; // that a run can live: a file takes minutes, and CI ends a whole half of them after 30
const BORN = Date.UTC(2027, 0, 1); // no run has a folder from before this file
const ANSWER = 5000; // for ps and lsof: one that waits for a drive holds no test
const env = { ...process.env, LC_ALL: "C.UTF-8", TZ: "UTC" }; // as it was before a test changed it
const wait = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const ask = (program, ...args) => { const r = spawnSync(program, args, { env, encoding: "utf8", maxBuffer: 1 << 28, timeout: ANSWER, killSignal: "SIGKILL", stdio: ["ignore", "pipe", "ignore"] }); return { pid: r.pid, said: r.error ? "" : r.stdout }; };

// The user's own processes, or those with these ids, by id, without the ps itself and those that ended and wait for their parent (Z). None: ps said nothing.
function processes(...which) {
  const { pid: ps, said } = ask("ps", ...which, "-ww", "-o", "pid=,ppid=,stat=,lstart=,command="), rows = said.matchAll(/^ *(\d+) +(\d+) +[^Z\s]\S* +\w+ +(\w+ +\d+ [\d:]+ \d+) +(.*)$/gm);
  return new Map([...rows].map(([, pid, parent, began, command]) => [Number(pid), { parent: Number(parent), began: Date.parse(`${began} UTC`), command }]).filter(([pid]) => pid !== ps));
}

function lives({ pid, began }, now) {
  try { process.kill(pid, 0); } catch (e) { if (e.code === "ESRCH") return false; }
  if (now - began < YOUNG) return true;
  const p = processes("-p", String(pid)).get(pid);
  return !p || p.began <= began + SLACK;
}

// Where a process comes from: `own`, or the topmost one, whose parent is process 1. None when one on the way began before the run or is not seen.
function origin(all, pid, began, own) {
  for (let p; (p = all.get(pid)) && p.began >= began - SLACK; pid = p.parent) if (p.parent === own || p.parent === 1) return p.parent === own ? own : pid;
}

// When the computer started. NaN where it does not say: then no run counts as younger.
const booted = () => { try { return Date.now() - os.uptime() * 1000; } catch { return NaN; } };

// All processes, and where they work: for a run at its own end only those that can be of it, mostly none, so that lsof is not asked. Null: it could not look.
function look(own, began) {
  const all = processes("-x"), ids = own && [...all.keys()].filter(pid => origin(all, pid, began, own)).join(",");
  if (!all.size) return null;
  const { said } = ids === "" ? { said: "" } : ask("lsof", "-w", "-a", ...(own ? ["-p", ids] : ["-u", String(process.getuid?.())]), "-d", "cwd", "-Fn");
  if (!said && (!own || (ids && processes("-p", ids).size))) return null;
  return { all, cwds: new Map([...said.matchAll(/^p(\d+)\n(?:f.*\n)?n(.*)$/gm)].map(([, pid, cwd]) => [Number(pid), cwd])) };
}

// Who works in the folder of a run or names it: `of` the run, and how many others, its name as a part of any other path among them.
function around({ folder, began }, { all, cwds }, own, boot) {
  const text = name => name.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&"), real = fs.realpathSync(folder), end = "(?![\\p{L}\\p{M}\\p{N}_.-])";
  const names = [folder, real, real.replace(/^\/private(?=\/(?:tmp|var)\/)/, "")].map(text).join("|"); // macOS has /tmp and /var as links into /private
  const exact = new RegExp(`(?:^|file:\\/\\/|[^\\p{L}\\p{M}\\p{N}_./:-])(?:${names})${end}`, "u"), alike = new RegExp(`(?<![\\p{L}\\p{M}\\p{N}_.-])${path.basename(folder)}${end}`, "u");
  const near = by => [...all].filter(([pid, p]) => pid !== process.pid && (by.test(p.command) || by.test(cwds.get(pid) || ""))).map(([pid]) => pid);
  // Whether the tests can have left it, by the first word after its program, which has to be a script: with the node of this run one of the
  // folder, or one of this checkout when a later word names the folder; with another program one of the folder whose first line names just
  // that program, which ps may still show behind the env that is about to become it (#1050). Anything else, an option or code in that place above all, is left alone: a command does not tell what its words mean.
  const ours = ({ command: shown }, cwd) => {
    try {
      const [env, command] = shown.startsWith("/usr/bin/env ") ? [true, shown.slice(13)] : [false, shown];
      const node = !env && command.startsWith(`${process.execPath} `), program = node ? process.execPath : command.split(" ", 1)[0];
      const [, word, rest] = /^ ([^\s-]\S*)(.*)$/.exec(command.slice(program.length)), script = fs.realpathSync.native(path.resolve(path.isAbsolute(word) ? "/" : cwd, word));
      const within = dir => script.startsWith(fs.realpathSync.native(dir) + path.sep);
      if (node) return within(folder) || (within(path.join(__dirname, "..")) && exact.test(rest));
      const [, by, name] = /^#!\s*(\S+)[^\S\n]*(\S*)/.exec(within(folder) && fs.statSync(script).isFile() ? fs.readFileSync(script, "utf8") : "");
      return by === "/usr/bin/env" ? Boolean(name) && program === name : !env && program === by;
    } catch { return false; } // no such word, or no such file any more: a path with a space is cut at it
  };
  const sure = new Set(near(exact)), left = pid => began >= boot && all.get(pid).began <= began + LONGEST && ours(all.get(pid), cwds.get(pid));
  const of = [...sure].filter(pid => { const from = origin(all, pid, began, own); return from && (from === own || left(from)); });
  return { of, others: near(alike).length - of.length };
}

// Ends what is left of these runs and then takes their folders, with one look at a time for all of them. `own`: the run at its own end.
function clear(runs, own, boot = booted()) {
  for (const end = Date.now() + PATIENCE; ; wait(25)) {
    const seen = runs.length && look(own, runs[0].began);
    runs = runs.filter(run => {
      try {
        const { of, others } = seen ? around(run, seen, own, boot) : { of: [], others: !own || fs.readdirSync(run.folder).length };
        if (!of.length && !others) remove(run.folder);
        for (const pid of of) {
          const was = seen.all.get(pid), now = processes("-p", String(pid)).get(pid);
          if (now && now.began === was.began && now.command === was.command) try { process.kill(pid, "SIGKILL"); } catch { /* it ended by itself */ }
        }
        return of.length;
      } catch { return false; } // another run took it, or the next one looks again
    });
    if (!runs.length || Date.now() > end) return;
  }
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

function takeBack(root, now = Date.now(), boot = booted()) {
  clear(fs.readdirSync(root, { withFileTypes: true }).flatMap(entry => {
    const [, pid, began] = (entry.isDirectory() && /^([1-9]\d*)-([0-9a-z]+)$/.exec(entry.name)) || [], run = { folder: path.join(root, entry.name), pid: Number(pid), began: parseInt(began, 36) };
    return run.began >= BORN && run.began <= now + SLACK && !lives(run, now) ? [run] : [];
  }), undefined, boot);
}

function begin() {
  const root = path.join(os.tmpdir(), "vera-tests"), began = Math.floor(performance.timeOrigin), folder = path.join(root, `${process.pid}-${began.toString(36)}`);
  // A run that ends takes the empty vera-tests away, maybe between the making of the two: then again.
  for (let k = 0; ; k++) try {
    fs.mkdirSync(root, { recursive: true, mode: 0o700 });
    const at = fs.lstatSync(root);
    if (!at.isDirectory() || (process.getuid && at.uid !== process.getuid())) throw Error(`${root} is no folder of this user: remove it, or give the tests another TMPDIR`);
    fs.mkdirSync(folder, { mode: 0o700 });
    break;
  } catch (e) { if (!e.code || k > 20) throw e; }
  for (const name of process.platform === "win32" ? ["TEMP", "TMP"] : ["TMPDIR"]) process.env[name] = folder;
  process.env.VERA_TEST_RUN = folder;
  takeBack(root);
  process.on("exit", () => clear([{ folder, began }], process.pid));
}

module.exports = { begin, takeBack };
