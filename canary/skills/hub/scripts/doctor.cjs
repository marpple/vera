#!/usr/bin/env node
"use strict";
// Says whether the Vera of this machine is in good shape: every install at the latest version, and every hub folder of
// the hub roots it is given in a state a hub leaves it in. It reads and reports. It installs, repairs, moves and deletes
// nothing: a hub folder is the record of its run, and another session may be running the hub.
//   node <this skill's folder>/scripts/doctor.cjs [--days <n>] [--mb <n>] [--claude-home <dir>]... [--codex-home <dir>]... [<hub root>...]
// <hub root> is the folder that holds the hub folders and the project files (SKILL.md, "Hub folder"), not a hub folder.
// With none, only the installs are checked. --days: how long an open hub may stay unwritten, and a prepared one unstarted,
// before a line says so (7). --mb: the size from which a folder is named (200). --claude-home, --codex-home: one more
// configuration folder of that client to read, beside the one this command runs with.
//
// The first line is "ok: ..." when no problem: and no warn: line follows, and "found: <p> problems and <w> warnings ..."
// otherwise. Then one line per finding, the problems first, each "<word>: <the install or the path>: <what, and what to do>":
//   problem:  an install behind the latest version, or from another marketplace; a state.js or an archive.js that cannot
//             be read as data, and a state.good.js that cannot where it is all that is left; a hub root that cannot be
//             listed or is a hub folder itself, and an entry of one that cannot be reached
//   warn:     with no sync running: an open hub whose items are all merged, one that nobody wrote for --days, and one that
//             counts a worker whose worktree is gone. A closed hub whose sync runs or whose workers' worktrees are still
//             there; a hub with only state.good.js left; a hub prepared --days ago and not started; a folder or a file of
//             the root that is no hub and no project file; this copy behind the latest version where it is a git checkout, or a copy in a client's plugin cache while an install of a client is current
//   note:     what needs nothing now: a hub that waits at its close for the developer's decisions, an open hub of an older layout, or with copies of the templates that are not this
//             copy's (the next resume sees to both), a folder over --mb (a closed hub's with the command that lists what
//             of it is not the record), the sync of a Claude app hub that closed a moment ago, a folder that holds only the stages of a
//             project as Plannotator showed them, and what could not be looked up or compared
// Installs: the copy this file runs from, each scope Claude Code records in plugins/installed_plugins.json of its
// configuration folder, and each Codex home, whose config.toml names the plugin and whose plugin cache holds its version.
// Both are read as files: `claude plugin list` writes into a folder it has not set up yet, and `codex plugin list` can
// take minutes in a home whose marketplace copy is missing. The latest version is the one latest.cjs looks up; without an
// answer (offline, VERA_UPDATE_CHECK=0) the installs are compared with the newest version on this machine, and a note says so. A client that is
// not on this machine prints nothing.
// Hub folders: a state.js is run as the page runs it (statefile.cjs), like statecheck.cjs and archive.cjs do, so give it
// only hub roots of your own. A hub whose sync runs is in use: no line tells anyone to resume it.
// Exit 0: no problem: line. Exit 1: at least one. Exit 2: the usage on stderr.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { run } = require("./statefile.cjs");
const { parse, newer, ownVersion, commands, latest, URL_DEFAULT, ROOT: PLUGIN_ROOT } = require("./latest.cjs"); // ROOT: the install this copy came from

const USAGE = "usage: node doctor.cjs [--days <n>] [--mb <n>] [--claude-home <dir>]... [--codex-home <dir>]... [<hub root>...]";
const ID = "vera-canary@mco", [PLUGIN, MARKET] = ID.split("@");
const SKILL = path.join(__dirname, "..");
const DAY_MS = 24 * 60 * 60 * 1000, MB = 1024 * 1024;
// How long after its close a Claude app hub's sync may still run: the cycle that sees the close and CLOSED_CYCLES more, of
// CYCLE_MS each (templates/sync.cjs), and 30 s for cycles that take longer. tests/doctor.test.cjs holds it to those numbers.
const CLOSING_MS = (5 + 1) * 15000 + 30000;

const opt = { days: 7, mb: 200, claude: [], codex: [] }, roots = [];
{
  const argv = process.argv.slice(2).flatMap(a => { const m = a.match(/^(--[a-z-]+)=([^]*)$/); return m ? [m[1], m[2]] : [a]; });
  const usage = () => { console.error(USAGE); process.exit(2); };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i], v = argv[i + 1];
    if (a === "--days" || a === "--mb") { if (!/^[1-9]\d{0,5}$/.test(v || "")) usage(); opt[a.slice(2)] = Number(v); i++; }
    else if (a === "--claude-home" || a === "--codex-home") { if (!v || v.startsWith("-")) usage(); opt[a.slice(2, -5)].push(path.resolve(v)); i++; }
    else if (!a || a.startsWith("-")) usage();
    else if (!roots.includes(path.resolve(a))) roots.push(path.resolve(a));
  }
}

// A path on one line: a control character in a name is written as its escape.
const show = p => String(p).replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, c => "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0"));
const quote = p => /^[\w@%+=:,.\/-]+$/.test(p) ? p : "'" + p.replaceAll("'", "'\\''") + "'";
const count = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
const real = p => { try { return fs.realpathSync(p); } catch { return path.resolve(p); } };
const lines = { problem: [], warn: [], note: [] };
// One finding is one line, whatever a path, a field of a file, or an error's message holds.
const say = (kind, where, what) => lines[kind].push(show(`${kind}: ${where}: ${what}`));
// The text of a regular file, or why there is none: reading a pipe would never return. absent: the file is not there.
function textOf(file) {
  try {
    if (!fs.statSync(file).isFile()) return { why: "is not a file" };
    return { text: fs.readFileSync(file, "utf8").replace(/^\ufeff/, "") };
  } catch (e) { return { why: `cannot be read (${e.code || e.message})`, absent: e.code === "ENOENT" || e.code === "ENOTDIR" }; }
}

// ---- installs ----

let installs = 0;
const found = []; // each install of a client, compared once the latest version is known
const covered = new Set(); // the folders of the installs the clients named: this copy is not counted twice
const caches = []; // the plugin cache of each client folder that was read
const sameFolder = (a, b) => real(a) === real(b);
// What a printed command starts with so that it acts on the folder of its line, whatever this session's own is: the
// variable set to the folder, or taken away where the folder is the client's default and this session names another.
function prefix(name, home, usual) {
  if (!sameFolder(home, usual)) return `${name}=${quote(home)} `;
  return process.env[name] && !sameFolder(process.env[name], usual) ? `env -u ${name} ` : "";
}

// Each scope Claude Code holds the plugin in, from the record of one configuration folder.
function claude(home, given) {
  const where = `Claude Code (${home})`, set = prefix("CLAUDE_CONFIG_DIR", home, path.join(os.homedir(), ".claude"));
  const record = textOf(path.join(home, "plugins", "installed_plugins.json"));
  if (record.why) { if (given || !record.absent) say("note", where, `its plugins/installed_plugins.json ${record.why}, so this folder was not read`); return; }
  let plugins;
  try { plugins = JSON.parse(record.text).plugins; } catch {}
  if (!plugins || typeof plugins !== "object") return say("note", where, "its plugins/installed_plugins.json holds no list of plugins, so its installs were not checked");
  caches.push(real(path.join(home, "plugins", "cache")));
  for (const [id, entries] of Object.entries(plugins)) {
    if (!id.startsWith(PLUGIN + "@")) continue;
    if (!Array.isArray(entries)) { say("note", where, `its record of ${id} is not a list of installs, so it was not checked`); continue; }
    for (const p of rows(entries)) {
      const scope = typeof p.scope === "string" ? p.scope : "user", project = typeof p.projectPath === "string" && p.projectPath;
      const at = `${where}, ${scope} scope${project ? ` of ${project}` : ""}`, here = project ? `, run in ${project}` : "";
      // A record of a project that is gone: no command can run there, and no session loads it.
      if (project && gonePath(project)) { say("note", at, `the folder of that project is gone, so this record of ${id} is stale and was not compared`); continue; }
      if (typeof p.installPath === "string") covered.add(real(p.installPath));
      found.push({ where: at, id, version: p.version, remove: `uninstall it there (\`${set}claude plugin uninstall ${quote(id)} --scope ${quote(scope)}\`${here})`,
        update: `\`${set}claude plugin marketplace update ${MARKET} && ${set}claude plugin update ${ID} --scope ${quote(scope)}\`${here}` });
    }
  }
}

// The plugin of one Codex home: config.toml names it, and the plugin cache holds one folder per version.
function codex(home, given) {
  const where = `Codex (${home})`, set = prefix("CODEX_HOME", home, path.join(os.homedir(), ".codex"));
  const config = textOf(path.join(home, "config.toml"));
  if (config.why) { if (given || !config.absent) say("note", where, `its config.toml ${config.why}, so this folder was not read`); return; }
  caches.push(real(path.join(home, "plugins", "cache")));
  for (const [, double, single] of config.text.matchAll(/^[ \t]*\[[ \t]*plugins[ \t]*\.[ \t]*(?:"([^"\n]+)"|'([^'\n]+)')[ \t]*\]/gm)) {
    const id = double || single;
    if (!id.startsWith(PLUGIN + "@")) continue;
    const cache = path.join(home, "plugins", "cache", MARKET, PLUGIN);
    let versions = [], why = "holds no version";
    if (id === ID) try { versions = fs.readdirSync(cache).filter(parse).sort((a, b) => newer(parse(a), parse(b)) ? -1 : 1); } catch (e) { if (e.code !== "ENOENT") why = `cannot be read (${e.code || e.message}) for a version`; }
    if (id === ID && !versions.length) { installs++; say("note", where, `its plugin cache ${why} of ${ID}, so its version was not compared`); continue; }
    if (versions.length) covered.add(real(path.join(cache, versions[0])));
    found.push({ where, id, version: versions[0], remove: `remove it there (\`${set}codex plugin remove ${quote(id)}\`)`, update: `\`${set}codex plugin marketplace upgrade ${MARKET} && ${set}codex plugin add ${ID}\`` });
  }
}

async function checkInstalls() {
  const mine = parse(ownVersion());
  let top = null;
  if (process.env.VERA_UPDATE_CHECK !== "0") {
    const ms = Math.min(Math.max(Number(process.env.VERA_UPDATE_TIMEOUT_MS) || 2000, 1), 60000);
    top = parse(await latest(process.env.VERA_CANARY_LATEST_URL || URL_DEFAULT, ms));
  }
  // The folder each client runs with here, then the ones that were named; a folder named twice is read once.
  for (const [check, first, more] of [[claude, process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), ".claude"), opt.claude], [codex, process.env.CODEX_HOME || path.join(os.homedir(), ".codex"), opt.codex]]) {
    const seen = new Set();
    for (const [home, given] of [[first, false], ...more.map(h => [h, true])]) {
      if (seen.has(real(home))) continue;
      seen.add(real(home));
      check(home, given);
    }
  }
  if (!top) {
    // With no answer, the newest version this machine holds is the one to be at: an install behind another shows.
    top = [mine, ...found.filter(f => f.id === ID).map(f => parse(f.version))].filter(Boolean).reduce((a, b) => (a && !newer(b, a) ? a : b), null);
    if (!top) return say("note", SKILL, "neither the latest version nor one on this machine could be read, so no install was checked");
    say("note", SKILL, `the latest version was not looked up, so the installs are compared with the newest on this machine, ${top.join(".")}`);
  }
  let current = false; // a client holds the plugin at the latest version
  for (const f of found) {
    installs++;
    if (f.id !== ID) { say("problem", f.where, `${f.id} comes from another marketplace than ${MARKET}, which no release reaches: ${f.remove} and install ${ID} (README.md, "Install")`); continue; }
    const its = parse(f.version);
    if (!its) say("note", f.where, `the version of ${ID} there${typeof f.version === "string" ? ` (${f.version})` : ""} is not a version, so it was not compared`);
    else if (newer(top, its)) say("problem", f.where, `${ID} is ${its.join(".")}, and ${top.join(".")} is out: ${f.update}`);
    else current = true;
  }
  // The copy this file runs from, when no client named its folder: a checkout, an install made with `npx skills`, or
  // the copy of a session that began before an update.
  if (covered.has(real(PLUGIN_ROOT))) return;
  installs++;
  const where = `this copy (${SKILL})`, here = real(PLUGIN_ROOT), cached = caches.some(c => here.startsWith(c + path.sep));
  if (!mine) say("note", where, "its VERSION holds no version, so it was not compared");
  else if (!newer(top, mine)) return;
  // Only a copy in a client's plugin cache is one that the client's update already replaced.
  else if (current && cached) say("warn", where, `it is ${mine.join(".")}, and ${ID} ${top.join(".")} is installed on this machine: a session that runs this copy holds the old skill until it starts again (in Claude Code, \`/reload-plugins\`)`);
  // A checkout is brought up to date by its owner, not by a client's update.
  else if (has(PLUGIN_ROOT, ".git") !== false) say("warn", where, `it is a git checkout at ${mine.join(".")}, and ${top.join(".")} is out: pull it when you want the newer skill (\`git -C ${quote(PLUGIN_ROOT)} pull\`)`);
  else say("problem", where, `it is ${mine.join(".")}, and ${top.join(".")} is out: \`${commands()}\``);
}

// ---- hub folders ----

const HUB_FILES = ["state.js", "state.good.js", "spec.md"];
const TEMPLATES = (() => { try { return fs.readdirSync(path.join(SKILL, "templates")).filter(n => n !== "state.js").sort(); } catch { return []; } })();
const hubs = { open: 0, closed: 0, other: 0 };
const cannotRead = e => `it cannot be read (${e.code || e.message})`;
const isDir = p => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };
// Only a path that is not there is gone: one that cannot be reached may still hold the work.
const gonePath = p => { try { fs.statSync(p); return false; } catch (e) { return e.code === "ENOENT" || e.code === "ENOTDIR"; } };
// Whether the folder holds the entry: true, false, or the error that kept it from being reached.
function has(dir, f) {
  try { fs.statSync(path.join(dir, f)); return true; }
  catch (e) { return e.code === "ENOENT" || e.code === "ENOTDIR" ? false : e; }
}
const msSince = file => { try { return Date.now() - fs.statSync(file).mtimeMs; } catch { return 0; } };
const daysSince = file => Math.floor(msSince(file) / DAY_MS);
// What a state file or archive.js gives under `key`, or why it gives nothing. Only a regular file is opened.
function data(file, key) {
  try {
    if (!fs.statSync(file).isFile()) return { why: "it is not a file" };
    const value = run(fs.readFileSync(file, "utf8").replace(/^\ufeff/, ""))[key];
    return value && typeof value === "object" && !Array.isArray(value) ? { value } : { why: `it sets no \`window.${key}\` object` };
  } catch (e) { return { why: e.step ? `it does not run as the page runs it (${e.message})` : cannotRead(e) }; }
}
// The pid of the hub folder's running sync, or 0. A pid that ps cannot be asked about counts as one: a hub that may be
// in use is never called left behind.
// The command must be this folder's sync, as maybeSync of templates/sync.cjs asks: after a reboot the pid may be another
// program's, and another hub's sync (an absolute path to another folder) is not this one.
function syncOf(dir) {
  const pid = Number((textOf(path.join(dir, "sync.pid")).text || "").trim());
  if (!Number.isInteger(pid) || pid <= 0) return 0;
  try { process.kill(pid, 0); } catch (e) { if (e.code !== "EPERM") return 0; }
  // ps escapes the bytes of a path outside ASCII unless its locale is UTF-8, and macOS reaches a folder by its name in NFC or NFD.
  const env = { ...process.env, LC_ALL: process.platform === "darwin" ? "en_US.UTF-8" : "C.UTF-8" };
  const r = spawnSync("ps", ["-ww", "-p", String(pid), "-o", "command="], { encoding: "utf8", timeout: 5000, killSignal: "SIGKILL", env });
  if (r.error || r.status !== 0) return pid;
  const cmd = r.stdout.normalize("NFC"), own = file => cmd.includes(file.normalize("NFC"));
  return own(path.join(dir, "sync.cjs")) || own(path.join(real(dir), "sync.cjs")) || /(^|\s)(\.\/)?sync\.cjs(\s|$)/.test(cmd) ? pid : 0;
}
// The bytes under a path, links not followed, and what cannot be read counted as nothing.
function bytes(p) {
  let st;
  try { st = fs.lstatSync(p); } catch { return 0; }
  if (!st.isDirectory()) return st.isFile() ? st.size : 0;
  let names = [];
  try { names = fs.readdirSync(p); } catch {}
  return names.reduce((n, name) => n + bytes(path.join(p, name)), 0);
}
// A closed hub's line names prune.cjs, which deletes in no other: another session may be running an open one.
function size(dir, closed) {
  let names = [];
  try { names = fs.readdirSync(dir); } catch {}
  const parts = names.map(name => [name, bytes(path.join(dir, name))]).sort((a, b) => b[1] - a[1]);
  const total = parts.reduce((n, [, b]) => n + b, 0);
  if (total >= opt.mb * MB) say("note", dir, `it holds ${Math.round(total / MB)} MB, ${Math.round(parts[0][1] / MB)} MB of it in ${parts[0][0]}`
    + (closed ? `, and its hub is closed: \`node ${quote(path.join(__dirname, "prune.cjs"))} ${quote(dir)}\` lists what of it is not the record` : ""));
}
const some = list => list.slice(0, 3).join(", ") + (list.length > 3 ? `, and ${list.length - 3} more` : "");
const rows = v => Array.isArray(v) ? v.filter(w => w && typeof w === "object") : [];

function checkHub(dir, S) {
  const closed = S.closed === true, pid = syncOf(dir), workers = rows(S.workers);
  let archived = [];
  if (has(dir, "archive.js") !== false) {
    const A = data(path.join(dir, "archive.js"), "HUB_ARCHIVE");
    if (A.why) say("problem", path.join(dir, "archive.js"), `${A.why}: the pages and the close read the merged items from it`);
    else archived = rows(A.value.workers);
  }
  if (closed) {
    hubs.closed++;
    // The close is the hub's last write to state.js. A time far ahead of the clock says nothing about it.
    if (pid && S.runtime === "claude-app" && Math.abs(msSince(path.join(dir, "state.js"))) < CLOSING_MS) say("note", dir, `the hub closed a moment ago, and its sync (pid ${pid}) serves the open pages until they have read the close: it ends by itself`);
    else if (pid) say("warn", dir, `the hub is closed, and its sync still runs (pid ${pid}): \`node ${quote(path.join(dir, "sync.cjs"))} --stop\``);
    const left = [...new Set([...workers, ...archived].map(w => w.path).filter(p => typeof p === "string" && p && p !== S.hubWorktree && isDir(p)))];
    if (left.length) say("warn", dir, `the hub is closed, and ${count(left.length, "worktree")} of its workers ${left.length === 1 ? "is" : "are"} still there (${some(left)}): clean up as step 1 of cleanup.md, "Closing the hub", does, unless a later hub took the folder`);
    return;
  }
  hubs.open++;
  if (!pid) { // a hub whose sync runs is in use: its session closes it and reconciles its workers
    const items = rows(S.lanes).flatMap(l => rows(l.items)), age = daysSince(path.join(dir, "state.js"));
    if (S.closing && S.closing.left > 0) say("note", dir, `the hub is at its close, and ${count(S.closing.left, "decision")} wait${S.closing.left === 1 ? "s" : ""} for the developer on closing.html: it closes once they are answered in its session`);
    else if (items.length && items.every(i => i.status === "merged")) say("warn", dir, `every one of its ${count(items.length, "item")} is merged and the hub is not closed: resume it to finish the close (cleanup.md, "Closing the hub")`);
    else if (age >= opt.days) say("warn", dir, `the hub is open, state.js was last written ${count(age, "day")} ago, and no sync runs: resume it to go on, or to park what is left and close it`);
    const lost = workers.filter(w => w.tone !== "done" && typeof w.path === "string" && w.path && gonePath(w.path));
    if (lost.length) say("warn", dir, `state.js counts ${count(lost.length, "worker")} whose worktree is gone (${some(lost.map(w => `${typeof w.item === "string" ? w.item : "?"}: ${w.path}`))}): the next resume reconciles the worker list`);
  }
  if (S.v !== 2) say("note", dir, "it was built by an older version of this skill: the next resume upgrades it (upgrade.md)");
  const file = f => { try { return fs.statSync(f).isFile() ? fs.readFileSync(f) : null; } catch { return null; } };
  const old = TEMPLATES.filter(t => { const mine = file(path.join(dir, t)), ours = file(path.join(SKILL, "templates", t)); return !mine || !ours || !mine.equals(ours); });
  if (old.length) say("note", dir, `${old.length} of the ${TEMPLATES.length} files copied from this skill's templates are missing or not this copy's: the next resume copies them again`);
}

const seenHubs = new Set();
// A folder in which the stages of a project were shown before it had a hub: approvals/ with STAGES.md, and nothing beside it.
function stagesOnly(dir) {
  try { return fs.readdirSync(dir).every(n => n === "approvals" || n.startsWith(".")) && has(dir, path.join("approvals", "STAGES.md")) === true; } catch { return false; }
}
function checkRoot(root) {
  let entries;
  try { entries = fs.readdirSync(root, { withFileTypes: true }); }
  catch (e) {
    if (e.code === "ENOENT") return say("note", root, "there is no such folder, so it holds no hub");
    return say("problem", root, `it cannot be listed (${e.code || e.message}), so its hubs were not checked`);
  }
  if (HUB_FILES.some(f => has(root, f) === true)) return say("problem", root, "it is a hub folder itself: give the hub root that holds it");
  for (const name of entries.map(e => e.name).sort()) {
    const dir = path.join(root, name);
    if (name.startsWith(".")) continue;
    let folder = false;
    try { folder = fs.statSync(dir).isDirectory(); }
    catch (e) { if (e.code !== "ENOENT" && e.code !== "ENOTDIR") { say("problem", dir, `it cannot be reached (${e.code || e.message}), so it was not checked: it may hold a hub`); continue; } }
    if (!folder) {
      if (!name.endsWith(".project.md")) say("warn", dir, "a hub root holds hub folders and project files, and this is neither: a hub of an older layout kept its specs, reviews and patches beside the hub folders, so read it before you remove it");
      continue;
    }
    const held = HUB_FILES.map(f => has(dir, f)), at = held.findIndex(h => h !== false);
    // A hub reached twice, by a link or by a root given under two names, is one hub.
    if (at >= 0) { if (seenHubs.has(real(dir))) continue; seenHubs.add(real(dir)); }
    if (at < 0 && stagesOnly(dir)) { say("note", dir, 'it holds approvals/ alone, with the stages of a project as Plannotator showed them: the record of what the developer was shown, and of any answer they gave (staging.md, "The stages in Plannotator"). It stays as it is'); continue; }
    if (at < 0) { say("warn", dir, "it holds no state.js, state.good.js, or spec.md, so it is no hub folder: a hub of an older layout kept its specs, reviews and patches beside the hub folders, so read it before you remove it"); continue; }
    const file = path.join(dir, HUB_FILES[at]);
    const S = held[at] === true && at < 2 ? data(file, "HUB_STATE") : null;
    size(dir, at === 0 && S && !S.why && S.value.closed === true);
    if (held[at] !== true) { hubs.other++; say("problem", file, cannotRead(held[at])); continue; }
    if (at === 2) {
      hubs.other++;
      const age = daysSince(file);
      if (age >= opt.days) say("warn", dir, `it was prepared ${count(age, "day")} ago and has not started: start it (handover.md, "A handover that was cut short"), or ask the developer whether it is still wanted`);
      continue;
    }
    if (S.why) { hubs.other++; say("problem", file, `${S.why}: its hub is neither open nor closed until someone reads the file`); continue; }
    if (at === 0) { checkHub(dir, S.value); continue; }
    if (S.value.closed === true) { hubs.closed++; continue; }
    hubs.other++;
    if (syncOf(dir)) continue; // its own sync runs: the hub's session is at it
    say("warn", dir, 'its state.js is gone and a saved copy is left: resume the hub, which puts the copy back (dashboard.md, "state.good.js")');
  }
}

(async () => {
  await checkInstalls();
  for (const root of roots) checkRoot(root);
  const n = hubs.open + hubs.closed + hubs.other, p = lines.problem.length, w = lines.warn.length;
  const checked = `${count(installs, "install")} and ${count(n, "hub folder")}${n ? ` (${hubs.open} open, ${hubs.closed} closed)` : ""}`;
  const first = p || w ? `found: ${count(p, "problem")} and ${count(w, "warning")} in ${checked}` : `ok: ${checked} checked, nothing to look at`;
  const text = [first, ...lines.problem, ...lines.warn, ...lines.note].join("\n") + "\n";
  process.stdout.on("error", () => process.exit(p ? 1 : 0)); // a reader that went away
  process.stdout.write(text, () => process.exit(p ? 1 : 0));
})();
