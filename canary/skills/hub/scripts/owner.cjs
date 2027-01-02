"use strict";
// Who started a wait, for the scripts that wait for a session, such as checkswait.cjs. A session that is killed leaves the shells it started and what they run, so a
// wait has to see for itself that nobody is left to hear it. It starts no program but `ps`, and ends none.
// A script that may require nothing of this folder, as templates/sync.cjs, holds the lines between the two marks as they are here: tests/waits-end.test.cjs compares them.
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");

// The owner of a wait: the nearest process above this one that is no shell, { pid, born, line }. Its id alone does not tell it, since another program can get that, so the time it
// began stands beside it. line: what started this process, which for a line of a shell is that shell. A launcher of node between them is passed over: it ends with this process.
// Without pid none is known, nothing ends early, and the wait keeps its longest time. { line, asked: Infinity }: none will be, since the one above had ended and what adopts such
// processes stands there. { asked, missed }: ps gave no answer, as on a busy computer, or one in doubt, and ownerGone asks again. An owner found that way keeps missed: the session
// can have ended before the answer, so the longest time holds beside it. In the moments before a first answer that is as good as never, and a wait for a session that lives goes on.
// Linux reckons the time of ps from when it started, which moves with the clock: there the ticks since then stand for it, in /proc.
const ticks = pid => { try { return fs.readFileSync(`/proc/${pid}/stat`, "utf8").replace(/^.*\)\s+/s, "").split(" ")[19]; } catch { return ""; } };
const OWNER_MS = Number(process.env.VERA_OWNER_MS) || 60000, SOON_MS = [5000, 15000, 30000]; // how often ps is asked for the owner, and before the first questions after one it gave no answer
const SHELL = /^-?(?:.*\/)?(?:sh|bash|zsh|dash|ash|ksh|mksh|csh|tcsh|fish|nu|pwsh)$/, NODE = /(?:^|\/)node$/, ADOPTS = /(?:^|\/)(?:launchd|systemd|init)$/;
const askPs = (args, time = 5000) => { try { return execFileSync("ps", args, { encoding: "utf8", timeout: time, killSignal: "SIGKILL", maxBuffer: 1 << 26, stdio: ["ignore", "pipe", "ignore"], env: { ...process.env, LC_ALL: "C", TZ: "UTC" } }).split("\n"); } catch { return []; } };
function processes(which, time) {
  return askPs([...which, "-o", "pid=,ppid=,stat=,lstart=,comm="], time)
    .map(l => l.match(/^\s*(\d+)\s+(\d+)\s+(\S+)\s+(\S+\s+\S+\s+\d+\s+[\d:]+\s+\d+)\s+(.*\S)/)).filter(Boolean).map(([, pid, ppid, stat, at, comm]) => ({ pid: Number(pid), ppid: Number(ppid), stat, at, born: ticks(pid) || at, comm }));
}
// Whether the process right above is a launcher of node (Volta), which starts the real one as its child and ends with it. What it runs tells: it is named node, and its command
// ends with the script and the words of this one. What stands above it does not, since zsh replaces itself by the last command of a line. ps writes other letters in signs of its
// own, the same for both. null, a doubt: the words come after a flag, so that it may be a program that was given them, or ps does not give this command up to its last letters,
// and so may have cut or changed the other one too, or gives only the name of that one, in brackets. Nor do these letters tell it where the last word ends with a space, a slash,
// a backslash or a letter outside ASCII, though ps may have given both whole: such a wait below a node that is no launcher knows no session, and its longest time holds.
function launches(above) {
  if (!NODE.test(above.comm)) return false;
  const lines = askPs(["-ww", "-o", "pid=,args=", "-p", `${process.pid},${above.pid}`]), of = pid => (lines.map(l => l.match(/^\s*(\d+) (.*)$/)).find(m => m && Number(m[1]) === pid) || [])[2] || "";
  const mine = of(process.pid), its = of(above.pid), words = mine.split(" ").slice(process.argv0.split(" ").length).join(" "), last = process.argv.slice(1).join(" ").match(/[!-.0-[\]-~]*$/)[0];
  const before = its.slice(0, -words.length - 1), same = words && its.endsWith(" " + words) && NODE.test(before);
  if (same && !before.includes(" -")) return true;
  if (process.ppid !== above.pid) return false; // it ended meanwhile: whichever it was, nobody is left for this process
  return !same && /^[^(]/.test(its) && last && mine.endsWith(last) ? false : null;
}
function findOwner() {
  const all = new Map(processes(["-A"], 20000).map(p => [p.pid, p])), first = all.get(process.ppid), passed = first && launches(first); // on a busy computer the whole list takes a while
  const line = passed ? all.get(first.ppid) : first;
  let p = passed === null ? null : line;
  while (p && SHELL.test(p.comm)) p = all.get(p.ppid);
  if (!p) return { asked: Date.now(), missed: 0 };
  return p.pid > 1 && !ADOPTS.test(p.comm) ? { pid: p.pid, born: p.born, line: line.pid, asked: Date.now() } : { line: line.pid, asked: Infinity };
}
// Whether it is gone. Each look asks only whether the id still lives, which starts no program, and ps once a minute whether it is still the same process, and no zombie.
function ownerGone(o) {
  if (!o) return false;
  if (o.pid) try { process.kill(o.pid, 0); } catch (e) { if (e.code !== "EPERM") return true; }
  if (Date.now() - o.asked < (o.pid ? OWNER_MS : Math.min(OWNER_MS, SOON_MS[o.missed] || OWNER_MS))) return false;
  if (!o.pid) { Object.assign(o, findOwner(), { missed: o.missed + 1 }); return false; }
  o.asked = Date.now();
  const [p] = processes(["-p", String(o.pid)]);
  return !!p && (p.born !== o.born || p.stat.startsWith("Z"));
}
const OWNER_GONE = "ended: the session that started this is gone"; // what a wait says then, and it exits with 4
// End of the owner.

// The owner for a file that others go by, such as the one of a page: nobody looks for it there again, so a ps that gave no answer is asked once more now.
function ownerToName() {
  let o = findOwner();
  if (o.missed === 0) o = findOwner();
  return o.pid ? o : null;
}

const bornOf = (pid, time) => processes(["-p", String(pid)], time)[0]?.born; // undefined where ps does not say

// Whether something that stays on, such as a page or its server, has been without its session for longer than it may: the limits are those of sync.cjs, by the same names, the
// shorter since the session ended, the longer where none was told. A new sign of life begins the time anew, and none is counted in which the computer slept.
//   file: { owner }, which every start writes, also one that finds it running, since a hub and a start can go on in another session. look: how often this is asked.
//   seen: what the one who asks knows from look to look. lives: whether the owner does. since: when it was named.
const ms = (name, byDefault) => Number(process.env[name]) || byDefault;
const NAP_MS = ms("VERA_NAP_MS", 2 * 60000), LOST_MS = ms("VERA_LOST_MS", 30 * 60000), SILENT_MS = ms("VERA_SILENT_MS", 6 * 3600000);
function alone(file, seen, look, sign) {
  const now = Date.now(), gap = now - (seen.at || now);
  try {
    const text = fs.readFileSync(file, "utf8"), { owner } = JSON.parse(text);
    if (text !== seen.text) Object.assign(seen, { text, owner: owner && { ...owner, asked: 0 }, since: fs.statSync(file).mtimeMs });
  } catch { /* none was named yet, or its folder is gone */ }
  Object.assign(seen, { at: now, lives: !!seen.owner && !ownerGone(seen.owner) });
  seen.ms = seen.lives || sign ? 0 : (seen.ms || 0) + (gap > NAP_MS ? look : gap);
  return seen.ms >= (seen.owner ? LOST_MS : SILENT_MS);
}

module.exports = { findOwner, ownerToName, ownerGone, OWNER_GONE, processes, bornOf, ticks, ms, alone, NAP_MS };
