"use strict";
const { execFileSync: call } = require("node:child_process"), execFileSync = call.plain || call; // a ps that hangs is an answer here, and fails no file (git-env.cjs)

// Not a test: how a test ends what it started and holds no child object for. The computer gives an id out again, a busy one within two minutes, and a
// signal to an id from a list or a file then ends a program of somebody else (#1046). kill() of a child object needs none of this: Node sends nothing once it ended.
//
// Ends each of these that still is what the test noted, and returns those: { pid, at, words }. `at` is a moment at which the id was the test's own, so what has the id
// now is the same process only if it began by then; `words`, where the test knows some, have to be in its command. A note without `at` names nothing.
// ps gives a start in whole seconds, cut off, so a process that began later in the second of the note would pass too. It cannot have the id: the ids come round in a minute at the soonest.
// Where ps fails, hangs or names nothing this throws and sends nothing, so that no test takes that for the end of what it waits for. UTC, since in the hour that a clock is set back a local time names two moments.
function endOwn(noted, signal = "SIGKILL") {
  if (!noted.length) return [];
  const now = execFileSync("ps", ["-ww", "-A", "-o", "pid=,pgid=,lstart=,command="], { encoding: "utf8", maxBuffer: 1 << 28, timeout: 5000, killSignal: "SIGKILL", env: { ...process.env, LC_ALL: "C.UTF-8", TZ: "UTC" } })
    .split("\n").map(l => /^\s*(\d+)\s+(\d+)\s+(.{24})\s(.*)$/.exec(l)).filter(Boolean);
  if (!now.length) throw Error("ps named no process");
  return noted.filter(({ pid, at, words = "", group }) => {
    if (!(pid > 1) || !now.some(([, id, of, began, command]) => Number(group ? of : id) === pid && Date.parse(`${began} UTC`) <= at && command.includes(words))) return false;
    try { process.kill(group ? -pid : pid, signal); } catch { /* it ended in this moment */ }
    return true;
  });
}

// The process group that this child leads, as endOwn takes it, called right after the spawn: no id is given out while a group has it, so one of which a process began before the child ended is still that group. It has no words: what the child started has a command of its own.
function held(kid) {
  const own = { pid: kid.pid, group: true, at: kid.exitCode === null && kid.signalCode === null ? Infinity : 0 };
  kid.once("exit", () => { own.at = Date.now(); });
  return own;
}

module.exports = { endOwn, held };
