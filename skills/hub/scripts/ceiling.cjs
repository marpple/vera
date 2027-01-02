#!/usr/bin/env node
"use strict";
// Works out how many workers this machine carries at once, and says what set the number: the default of `workerCap`
// (references/splitting.md, "How many workers at once").
//   node <this skill's folder>/scripts/ceiling.cjs <hub folder> [--named <n>]
// Exit 0: one line, "ceiling: <n>; set by the cores|the memory|the other hubs: <why>". With --named, the number the developer named
//   is the ceiling, never lowered: "ceiling: <n>; named by the developer", and after it, when the machine carries fewer, how many
//   and why. It ends with "; the memory could not be read and decides nothing" when that reading failed.
// Exit 2: "cannot check: usage: ...".
// The lowest of three numbers holds, and never less than 1:
//   - The cores: half of them, at least 2, and at most 4 for one hub.
//   - The memory that is available now, less KEEP, by WORKER for each worker, and this hub's own workers at work. Every session that
//     runs already has its memory, so the workers of other hubs are not taken off a second time.
//   - The other hubs: half the cores (at least 2) less their workers at work. The 4 is a limit for one hub and not for the machine,
//     so a machine with many cores carries two full hubs.
// Another hub's worker counts while all of this holds: the hub's state.js runs as data and is not `closed`; its sync wrote live.js
// in the last LIVE_MS; the worker's row is `active` (one that waits for a merge is not at work), or the sync found it before
// state.js named it; and the sync lists its workspace, with a sign of life in the last SEEN_MS. A sync outlives its hub's session, so
// without the last one a hub left open would hold its places for good; a worker that waits for an answer over night keeps its place.
// It finds the hubs of every repository and of each channel (a hub root is a folder beside the worktrees whose name starts with
// "_") in three places: the workspaces folder this hub is in, Orca's default one, and the one of the Claude desktop app. Not
// counted: hubs in another workspaces folder that Orca was set to, and sessions that no hub started, which the memory alone shows.
// It writes nothing, and starts no program but vm_stat, on macOS. Required by another script, it prints nothing.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { run } = require("./statefile.cjs");

// A session with every process it started took 600 to 790 MB (issue #721, eleven sessions): 1 GB leaves some for the checks it runs.
// KEEP is the hub's own session and a reviewer, 670 MB each on average, and as much again for what the developer opens next: what
// they have open already is not in the available memory.
const GB = 2 ** 30, WORKER = 1, KEEP = 3;
const HUB = 4; // the most workers one hub runs when nobody named a number
const LIVE_MS = 5 * 60000, SEEN_MS = 24 * 60 * 60000;

// The memory a program can still get, in GB, or null.
// macOS: free + file-backed + purgeable pages, which is what Activity Monitor leaves out of "Memory Used": free memory and "Cached
// Files". Measured on a Mac with 36 GB: 10.5 GB by this sum, 11.1 GB as total less App, Wired and Compressed Memory. os.freemem()
// said 2.0 GB, since it leaves out the files macOS drops when a program asks. Free + inactive said 14.1 GB, with the inactive pages of
// programs, which have to be compressed or swapped first, and memory_pressure 73%, 26 GB, which holds pages in use as well.
// vm_stat counts the speculative pages among the file-backed ones, and not among the free ones.
function available() {
  try {
    if (process.platform === "linux") return Number(/^MemAvailable:\s+(\d+) kB$/m.exec(fs.readFileSync("/proc/meminfo", "utf8"))[1]) * 1024 / GB;
    if (process.platform !== "darwin") return null;
    const out = execFileSync("vm_stat", { encoding: "utf8", timeout: 5000, killSignal: "SIGKILL", stdio: ["ignore", "pipe", "ignore"] });
    const n = re => Number(re.exec(out)[1]);
    return (n(/^Pages free:\s+(\d+)\.$/m) + n(/^File-backed pages:\s+(\d+)\.$/m) + n(/^Pages purgeable:\s+(\d+)\.$/m)) * n(/page size of (\d+) bytes/) / GB;
  } catch { return null; } // the command failed, or a line is not there
}

const list = dir => { try { return fs.readdirSync(dir).map(name => path.join(dir, name)); } catch { return []; } };
const real = p => { try { return fs.realpathSync(p); } catch { return path.resolve(p); } };
const object = v => v && typeof v === "object" ? v : {};
const within = (at, ms) => Math.abs(Date.now() - Date.parse(at)) < ms;

// The number of workers at work in one hub folder. One that cannot be read as data has none.
function atWork(dir) {
  try {
    const data = (file, key) => object(run(fs.readFileSync(path.join(dir, file), "utf8"))[key]);
    const live = data("live.js", "HUB_LIVE");
    if (!within(live.at, LIVE_MS)) return 0;
    const state = data("state.js", "HUB_STATE"), seen = object(live.workers);
    if (state.closed === true || !Array.isArray(state.workers)) return 0;
    const items = [...state.workers.filter(w => object(w).tone === "active").map(w => String(w.item)), ...Object.keys(object(live.discovered))];
    return [...new Set(items)].filter(item => within(object(seen[item]).at, SEEN_MS)).length;
  } catch { return 0; }
}
function others(hub) {
  const workspaces = [path.resolve(hub, "..", "..", ".."), path.join(os.homedir(), "orca", "workspaces"), path.join(os.homedir(), ".vera", "workspaces")];
  const roots = workspaces.flatMap(list).flatMap(list).filter(dir => path.basename(dir).startsWith("_"));
  const dirs = new Set(roots.flatMap(list).map(real));
  dirs.delete(real(hub));
  const counts = [...dirs].map(atWork).filter(Boolean);
  return { workers: counts.reduce((a, b) => a + b, 0), hubs: counts.length };
}

// For the hub in that folder: its ceiling (`named`, when the developer named one), how many workers this machine carries for it, what
// sets that number, and the line of all this. `own`: how many of its own workers have their memory already, for a caller that knows them.
function ceiling(hub, named = 0, own = atWork(hub)) {
  const cores = os.cpus().length, half = Math.max(2, Math.floor(cores / 2)), memory = available(), { workers, hubs } = others(hub);
  const all = [{ carries: half, by: "the cores", why: `half of ${cores} cores, at least 2` }];
  if (memory !== null) all.push({ carries: own + Math.floor((memory - KEEP) / WORKER), by: "the memory",
    why: `${Math.floor(memory * 10) / 10} GB of memory are free${own ? ` beside the ${own} worker${own === 1 ? "" : "s"} at work here` : ""}, of which ${KEEP} GB stay for the hub and the developer, and a worker takes ${WORKER} GB` });
  all.push({ carries: half - workers, by: "the other hubs", why: `${workers} worker${workers === 1 ? " is" : "s are"} at work in ${hubs} other hub${hubs === 1 ? "" : "s"}, and ${cores} cores carry ${half}` });
  const { by, why, ...least } = all.reduce((a, b) => b.carries < a.carries ? b : a), carries = Math.max(1, least.carries), today = Math.min(HUB, half);
  const said = named ? `named by the developer${named > carries ? `, above the ${carries} this machine carries: ${why}` : ""}`
    : carries < today ? `set by ${by}: ${why}` : `set by the cores: ${all[0].why} and at most ${HUB}`;
  const n = named || Math.min(HUB, carries);
  return { ceiling: n, carries, why, line: `ceiling: ${n}; ${said}${memory === null ? "; the memory could not be read and decides nothing" : ""}` };
}

module.exports = { ceiling };
if (require.main === module) {
  const [hub, flag, n, ...more] = process.argv.slice(2), named = flag === "--named" && /^[1-9]\d{0,2}$/.test(n || "") ? Number(n) : 0;
  if (!hub || hub.startsWith("--") || (flag !== undefined && !named) || more.length) {
    console.log("cannot check: usage: node ceiling.cjs <hub folder> [--named <n>]");
    process.exit(2);
  }
  console.log(ceiling(hub, named).line);
}
