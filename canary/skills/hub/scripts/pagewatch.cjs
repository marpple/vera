"use strict";
// The keeper of a page of Plannotator: filereview.cjs and codereview.cjs start it, detached, and it starts the page as its own child. So from its first moment a page has
// somebody beside its hub who knows it for certain, whatever files are there and whoever was ended meanwhile. Required by the scripts, never run by the hub.
// It ends the page once its hub is gone, or the hub's record of the page is, and itself once the page is over. What the developer wrote in a page and has not sent is theirs,
// so a page whose hub lives never ends for its age. Beside the page's log, with the same name before the dot:
//   .watch  { pid, born, argv, page }: the keeper, how to start it again, and the page. The keeper writes it, and it is there as long as the keeper has something to do.
//           A keeper somebody killed leaves it: the command that waits for the page (opened), the next start of any page (again), and the sync of its hub as it ends
//           (watchAgain in templates/sync.cjs) start a new one, which goes on with that page. None of them ends a process. A keeper that finds another one's id there leaves.
//           Nothing else names the page: one whose keeper was killed, and whose hub folder was removed before another followed, stays until the developer decides or closes it.
//   .owner  { owner }: the session the page is for. start writes it, also when it finds the page open, since a hub can go on in another session.
//   VERA_PAGE_LOOK_MS: how often it looks at the hub, 15000 by default. The limits are those of the sync, by the same names. VERA_PAGE_WORD_MS: opened, below.
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { findOwner, bornOf, ms, alone, NAP_MS } = require("./owner.cjs");
const { run, topFields } = require("./statefile.cjs");
const pn = require("./plannotator.cjs");

const LOOK_MS = ms("VERA_PAGE_LOOK_MS", 15000);
const json = file => { try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return null; } };
const put = (file, value) => { const tmp = `${file}.${process.pid}.tmp`; fs.writeFileSync(tmp, JSON.stringify(value) + "\n"); fs.renameSync(tmp, file); }; // whole at each moment: half of it would read as a record that is gone
const list = dir => { try { return fs.readdirSync(dir).map(name => path.join(dir, name)); } catch { return []; } };
const mtime = file => { try { return fs.statSync(file).mtimeMs; } catch { return 0; } };
const beside = (file, ext) => file.replace(/watch$/, ext), clear = file => { for (const ext of ["watch", "owner", "ready"]) fs.rmSync(beside(file, ext), { force: true }); };

// Whether the hub is over for certain, in words, or "".
function over(hub) {
  if (!fs.existsSync(hub)) return "its folder is gone";
  try { return topFields(fs.readFileSync(path.join(hub, "state.js"), "utf8"), ["closed"]).closed === true ? "it is closed" : ""; } catch { return ""; } // no state.js yet: the stages and the spec come before it
}
// Whether its session is lost the sync decides and writes into live.js, which it writes at least every NAP_MS. "silent" there has no proof, so an owner that lives is one
// against it. Where no sync runs the same limits hold (owner.cjs), each from the last time state.js was written.
function lost(hub, file, seen) {
  if (over(hub)) return over(hub);
  const wrote = mtime(path.join(hub, "state.js"));
  let live = {};
  try { live = run(fs.readFileSync(path.join(hub, "live.js"), "utf8")).HUB_LIVE || {}; } catch { /* no sync ran yet */ }
  const long = alone(beside(file, "owner"), seen, LOOK_MS, wrote !== seen.wrote || !live.ended && Date.now() - mtime(path.join(hub, "live.js")) < NAP_MS);
  seen.wrote = wrote;
  return long || live.ended && Date.parse(live.ended.at) > seen.since && (live.ended.why === "gone" || !seen.lives) ? "its session is gone" : "";
}

// Ends a page that another keeper started: only where ps shows the start time and the command that were recorded. Without ps, or without a recorded start, it is only asked at
// its own address, once it said there that it is this page. Any doubt leaves it alone until the next look.
async function endKnown(s) {
  const w = await pn.whose(s);
  if (w === "ours" && s.born) await pn.end(s);
  else if (w === "page" || w === "ours" && await s.shows()) await pn.ask(s.url, "/api/exit", "POST");
}

// The keeper's own run, for the page that `launch` ({ bin, args, cwd, mark, out }) starts, or for the one a keeper before it started.
//   shows(url): whether the page there is this one. mine(): whether the hub's record still names it. decided(): whether its decision is there.
//   done(why): called once the page is over, with why this keeper ended it, or "": then wake(wanted), when given, tells the hub, as long as wanted() holds.
async function keep({ hub, file, argv, launch, waitMs, shows, mine, decided, done, wake }) {
  let born, page = launch ? {} : (json(file) || {}).page || {}, child = null, stir = () => {};
  const note = () => { try { put(file, { pid: process.pid, born, argv, page }); return true; } catch { return false; } }; // false: its folder is gone
  const runs = () => (child ? !!child.pid && child.exitCode === null && child.signalCode === null : pn.alive(page.pid));
  const nap = time => runs() && new Promise(resolve => { const t = setTimeout(resolve, time); stir = () => { clearTimeout(t); resolve(); }; });
  const leave = () => { if ((json(file) || {}).pid === process.pid) clear(file); }, passed = () => { const now = json(file); return !!now && now.pid !== process.pid; }; // passed: another keeper goes on with this page
  note(); // first of all, so that whoever waits for the page finds this keeper
  born = bornOf(process.pid);
  if (launch) {
    const log = fs.openSync(beside(file, "log"), "a"), out = launch.out ? fs.openSync(launch.out, "a") : log;
    // A shell, which becomes the page once its id and its start are on record. A keeper that is killed before that closes the shell's stdin, and no page begins: so there is
    // none that nothing names. ps gets longer for the start than in a look, since it is asked once. The hub opens the page itself, in a tab the developer sees.
    child = spawn("/bin/sh", ["-c", 'read -r go && exec "$@" < /dev/null', "vera-page", launch.bin, ...launch.args], { cwd: launch.cwd, detached: true, stdio: ["pipe", out, log], env: { ...process.env, PLANNOTATOR_BROWSER: "none", PLANNOTATOR_READY_FILE: beside(file, "ready") } });
    child.on("error", () => {}).on("exit", () => stir());
    page = { pid: child.pid, born: child.pid && bornOf(child.pid, 20000), mark: launch.mark };
    child.stdin?.on("error", () => {}).end(note() ? "go\n" : "");
  } else note();
  if (!page.pid) return leave(); // it never began
  for (const until = Date.now() + waitMs; !page.url && runs() && !passed() && Date.now() < until; await pn.sleep(100)) page.url = pn.address(beside(file, "ready"), beside(file, "log")) || undefined;
  if (passed()) return;
  note(); // before the file with the address goes: a keeper that follows this one has it from here
  fs.rmSync(beside(file, "ready"), { force: true });
  const s = { ...page, shows: () => shows(page.url), ...(child ? { own: runs } : {}) }, mute = page.url ? "" : `no address within ${waitMs} ms`, seen = { since: Date.now() };
  let why = "", next = 0, lacking = 0, late = 0;
  for (; runs(); await nap(Math.min(2000, LOOK_MS))) {
    if (passed()) return;
    lacking = mine() ? 0 : lacking + 1;
    late = decided() ? late || Date.now() : 0; // a page that has its decision ends by itself in a moment
    if (Date.now() < next && lacking < 2 && fs.existsSync(hub) && !(late && Date.now() - late > 5000)) continue;
    next = Date.now() + LOOK_MS;
    why = mute || lost(hub, file, seen) || (lacking > 1 ? "its record is gone" : "");
    if (!child && ["gone", "other"].includes(await pn.whose(s))) break; // the id is another program's by now
    if (why || late && Date.now() - late > 5000) await (child ? pn.end(s) : endKnown(s));
  }
  if (!page.url) { // nobody ever saw it: whoever waits for it reads why, and takes the file away
    page = { failed: `plannotator gave no page address: ${why || (child ? `it exited (${child.signalCode || child.exitCode})` : "it ended")}. Its log ends: ${pn.tail(beside(file, "log"))}` };
    return note();
  }
  if (why) console.error(`the page was ended, since its hub is gone: ${why}`);
  await done(why);
  if (wake && !why) await wake(() => !over(hub));
  leave();
}

const spawnKeeper = (file, argv) => {
  const log = fs.openSync(beside(file, "log"), "a"), kid = spawn(process.execPath, argv, { cwd: path.parse(file).root, detached: true, stdio: ["ignore", log, log] });
  fs.closeSync(log);
  kid.on("error", () => {}).unref();
  return kid;
};
// Names the session that runs this command as the one the page is for.
const own = file => put(beside(file, "owner"), { owner: findOwner() });
// Starts the keeper, which starts the page: what follows "watch" in argv says which page it is, and launch how to start it.
function begin(file, argv, launch) { own(file); return spawnKeeper(file, [...argv, JSON.stringify(launch)]); }
// Waits for what the keeper says of its page: { pid, born, mark, url }, or { failed }, and no longer than two keepers need, one after the other.
// kid: the keeper, when this command started it. waitMs: how long a keeper waits for the address.
const longest = waitMs => 2 * waitMs + ms("VERA_PAGE_WORD_MS", 60000);
async function opened(file, waitMs, kid) {
  const until = Date.now() + longest(waitMs);
  for (let more = true; Date.now() < until; await pn.sleep(50)) {
    const up = kid && !!kid.pid && kid.exitCode === null && kid.signalCode === null, w = json(file) || {}, page = w.page || {}, runs = up || pn.alive(w.pid);
    if (!runs && page.pid && more) { more = false; kid = spawnKeeper(file, w.argv); continue; } // somebody killed it: another goes on with its page
    if (page.url) return page;
    if (runs && !page.failed) continue;
    if (!page.pid) clear(file); // there is no page
    return { failed: page.failed || "the process that keeps the page ended before the page was there" };
  }
  return { failed: `the process that keeps the page did not say within ${longest(waitMs) / 1000} s whether it is there` };
}

// A version before the keepers left its pages to their record alone. Such a page gets a keeper here, which knows no start time for it, so it only asks it, at its own address.
// First ps has to show that it is the page, since another program can have its id by now.
async function adopt(hub, dir, script) {
  const o = json(path.join(dir, "open.json")), u = [].concat((json(path.join(dir, "record.json")) || {}).units || []).pop();
  const [name, page] = o ? [`r${o.round}`, o] : u && u.state === "shown" ? [`u${u.n}`, u] : ["", {}], file = path.join(dir, `${name}.watch`);
  const known = { pid: page.pid, born: page.born, mark: page.mark || page.token || path.join(dir, `${name}.json`), url: page.url };
  if (!page.url || !(page.pid > 1) || fs.existsSync(file) || await pn.whose({ ...known, shows: async () => null }) !== "ours") return;
  put(file, { argv: [path.join(__dirname, script), "watch", hub, script === "specreview.cjs" ? "-" : path.basename(dir), name.slice(1), "-"], page: known });
}
// Starts a keeper for each page that has none, since its own was killed or an older version opened it, of this hub and of those beside it. One whose page is gone by now leaves at once.
async function again(hub) {
  const root = path.dirname(hub), hubs = `${root}/`.endsWith("/_hub-canary/") ? list(root) : [hub]; // spelled so for the packager: the preview's folder has another name
  for (const h of hubs) for (const [script, dirs] of Object.entries({ "specreview.cjs": [path.join(h, "spec-review")], "approval.cjs": list(path.join(h, "approvals")), "codereview.cjs": list(path.join(h, "code-review")) })) for (const dir of dirs) {
    await adopt(h, dir, script);
    for (const file of list(dir).filter(f => f.endsWith(".watch"))) {
      const w = json(file);
      if (w && !(pn.alive(w.pid) && (!w.born || (bornOf(w.pid) ?? w.born) === w.born))) spawnKeeper(file, [fs.existsSync(w.argv[0]) ? w.argv[0] : path.join(__dirname, path.basename(w.argv[0])), ...w.argv.slice(1)]); // an update takes the folder of the version before it away
    }
  }
}

module.exports = { keep, begin, opened, longest, own, again, json, put };
