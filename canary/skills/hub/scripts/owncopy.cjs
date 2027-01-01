#!/usr/bin/env node
"use strict";
// Gives a hub a copy of this skill of its own, which no client's update takes away (references/own-copy.md), and removes the copies no hub uses.
//   node <this skill's folder>/scripts/owncopy.cjs "<the folder the session's text came from>"     at the start of a hub
//     copy: <folder>           run from there. It is whole: made now, or there already and compared with this folder file by file
//     client: <folder>: <why>  no copy could be made: run from the client's folder, as without this script
//     read: <file> ...         after either, when that folder holds another version than the text of the session: the text to read first
//   ... owncopy.cjs --named <hub>     once its state.js names the copy as `skill`: that hub holds it from now on. ok: or refused:
//   ... owncopy.cjs --closed <hub>    last of all at a close: gone: for each copy that went, stays: when another hub uses this hub's, and
//                                     folder: where this skill is now, when the copy this ran from is gone. refused: while the hub is open
// A copy is ~/.vera/skills/<plugin>/<version>/ (VERA_SKILLS_DIR stands for ~/.vera/skills): hub/, which is this folder, and origin.json, which says
// what it came from: { root: the plugin's folder in its client, plugin, client, update: the commands that update it there, files: the sum of each file }.
// latest.cjs reads it, so that a script says the same from the copy. One version from two clients, or two accounts, is two copies: <version>-<8 letters>.
// It is built beside its place, compared, made read-only and then renamed, so there is a whole one or none. The files of templates/ stay writable: what
// a hub copies out of them has their mode.
// Who uses a copy is a file .used-<copy>-<12 letters>, of a name nobody writes again: a session that starts, for three days, and its hub, until --closed,
// until its folder is surely deleted, or three days after a close without --closed. The open hubs in the workspaces of Orca and of the Claude app count
// without one, by the `skill` of their state.js and of its saved copies. A start leaves its mark before it looks at the copy.
// What goes, and who removes it. In doubt (a folder nobody may enter, a disk that is not there, a file that cannot be read) it stays:
//   a mark                     its own session, at --named or when its start failed; its own hub at --closed; else anybody once it counts no more and
//                              its copy is gone
//   a copy nobody uses         any start and any close; a damaged one, the start that needs it. It is moved aside in one step to .old-<pid>-<12 letters>-
//                              <copy>, looked at again there, and put back when anybody uses it by now
//   .new-, .old- of a dead run any start and any close, in the same way
//   checkturn.cjs              any start and any close, once it stands there alone: the line of a worker names it (turnline.cjs, hubcopy.cjs)
//   an empty folder            any start and any close
// What this script did not write (another folder, a link, a file somebody added) stays, and so does the copy it is in.
// Exit 0; 2 with refused: and the usage.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createHash, randomBytes } = require("node:crypto");
const { parse, newer, ROOT, ORIGIN } = require("./latest.cjs");
const { topFields } = require("./statefile.cjs");

const PLUGIN = "vera-canary@mco", SKILL = path.join(__dirname, ".."), START_MS = 3 * 24 * 60 * 60 * 1000;
const PLACE = path.join(process.env.VERA_SKILLS_DIR || path.join(os.homedir(), ".vera", "skills"), PLUGIN.split("@")[0]);
const NAME = /^\d+\.\d+\.\d+(-[0-9a-f]{8})?$/, MARK = /^\.used-(.+)-[0-9a-f]{12}$/, CUT = /^\.(new|old)-(\d+)-[0-9a-f]{12}(?:-(\d+\.\d+\.\d+(?:-[0-9a-f]{8})?))?$/;
const LINE = path.join(PLACE, "checkturn.cjs"), LINE_TEXT = (() => { try { return fs.readFileSync(path.join(__dirname, "turnline.cjs")); } catch { return ""; } })(); // read now: a close deletes the copy this runs from
const isLine = () => { try { return fs.lstatSync(LINE).isFile() && fs.readFileSync(LINE).equals(LINE_TEXT); } catch { return false; } };
const sha = data => createHash("sha256").update(data).digest("hex"), real = (p, of = fs.realpathSync) => { try { return of(p); } catch { return path.resolve(p); } };
const onDisk = hub => real(hub, fs.realpathSync.native); // in the letter case of the disk; a root stays as its client names it, for the turn line
const list = dir => { try { return fs.readdirSync(dir).sort(); } catch (e) { if (/^(ENOENT|ENOTDIR)$/.test(e.code)) return []; throw e; } }; // it throws in doubt
const json = file => { try { return Object(JSON.parse(fs.readFileSync(file, "utf8"))); } catch { return {}; } };
const own = (...name) => path.join(PLACE, [...name.slice(0, 2), randomBytes(6).toString("hex"), ...name.slice(2)].join("-"));

// The sum of every file under a folder, by its name, and "" for a folder. It follows no link and throws at one.
function sums(dir, at = "") {
  return Object.assign({}, ...fs.readdirSync(path.join(dir, at), { withFileTypes: true }).sort((a, b) => a.name < b.name ? -1 : 1).map(e => {
    const name = at + e.name;
    if (e.isDirectory()) return { [`${name}/`]: "", ...sums(dir, `${name}/`) };
    if (!e.isFile()) throw Error(`${name} is neither a file nor a folder`);
    return { [name]: sha(fs.readFileSync(path.join(dir, name))) };
  }));
}
const whole = (hub, files) => { try { return JSON.stringify(sums(hub)) === JSON.stringify(files); } catch { return false; } };
const isFolder = dir => { try { return fs.lstatSync(dir).isDirectory(); } catch { return false; } };
// Whether a folder is a copy with nothing in it that this script did not put there. A file that changed or is missing makes no difference. With `part`
// it may be one that was cut off before hub/ was there, or after it was deleted.
function ours(dir, part) {
  try {
    const inside = isFolder(dir) && list(dir), hub = path.join(dir, "hub"), { files } = json(path.join(dir, "origin.json"));
    return inside && inside.every(n => n === "hub" || n === "origin.json") && (inside.includes("hub") ? Object.keys(sums(hub)).every(n => Object.hasOwn(files, n)) : Boolean(part));
  } catch { return false; }
}
// Sets the mode of each folder, and of each file for a copy that is done. It follows no link.
function modes(dir, folder, file) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory()) modes(path.join(dir, e.name), folder, path.basename(dir) === "hub" && e.name === "templates" ? null : file);
    else if (file && e.isFile()) fs.chmodSync(path.join(dir, e.name), file);
  }
  fs.chmodSync(dir, folder);
}
function remove(dir) {
  if (isFolder(dir)) (function open(d) { fs.chmodSync(d, 0o755); for (const e of fs.readdirSync(d, { withFileTypes: true })) if (e.isDirectory()) open(path.join(d, e.name)); })(dir);
  for (const d of [path.join(dir, "hub"), dir]) fs.rmSync(d, { recursive: true, force: true }); // origin.json last: it says what this was
}

const TERM = process.env.ORCA_TERMINAL_HANDLE; // without it no session knows its own mark again, and the mark ends by its age
function use(name, value) {
  const file = own(".used", name);
  for (let k = 0; ; k++) try { fs.mkdirSync(PLACE, { recursive: true }); fs.writeFileSync(file, JSON.stringify(value)); return file; }
  catch (e) { fs.rmSync(file, { force: true }); if (k || e.code !== "ENOENT") throw e; } // ENOENT: a close took the empty folder away in between
}
const marks = name => list(PLACE).filter(n => MARK.test(n) && (!name || n.match(MARK)[1] === name)).map(n => path.join(PLACE, n));
const nameOf = skill => path.basename(path.dirname(skill));
// The state of a hub, its copies by name. It throws in doubt.
function look(hub) {
  const files = list(hub), all = ["state.js", "state.good.js", "state.good.1.js", "state.good.2.js"].filter(f => files.includes(f)).map(f => topFields(fs.readFileSync(path.join(hub, f), "utf8"), ["closed", "skill"]));
  return { started: all.length > 0, closed: all.length > 0 && all[0].closed === true, skill: all.length ? all[0].skill : "", names: all.map(s => s.skill).filter(s => s && typeof s === "string").map(nameOf) };
}
const gone = file => { try { return !fs.lstatSync(file, { throwIfNoEntry: false }) && Boolean(fs.readdirSync(path.dirname(file))); } catch { return false; } }; // surely: its parent can be read
const young = file => Date.now() - fs.statSync(file).mtimeMs < START_MS;
// Whether a mark still counts: true in doubt. One that was cut off while it was written counts by its age, as a session's.
function holds(file) {
  try {
    const text = fs.readFileSync(file, "utf8"), hub = (() => { try { return JSON.parse(text).hub; } catch { return null; } })();
    return hub ? !gone(hub) && (!look(hub).closed || young(path.join(hub, "state.js"))) : young(file); // a closed hub still does its last steps
  } catch { return !gone(file); }
}
// Whether anybody uses a copy, apart from the mark `but`: true in doubt.
function used(name, but) {
  try {
    if (marks(name).some(f => f !== but && holds(f))) return true;
    for (const space of [path.join(os.homedir(), "orca", "workspaces"), path.join(os.homedir(), ".vera", "workspaces")])
      for (const repo of list(space)) for (const root of list(path.join(space, repo)).filter(n => n.startsWith("_")))
        for (const hub of list(path.join(space, repo, root))) { const s = look(path.join(space, repo, root, hub)); if (!s.closed && s.names.includes(name)) return true; }
    return false;
  } catch { return true; }
}
// Moves a folder aside, so that nobody finds half of it, and looks at it again there. Whether it went.
function drop(dir, name, but) {
  const old = own(".old", process.pid, name), place = path.join(PLACE, name);
  fs.renameSync(dir, old);
  if (used(name, but) || !ours(old, true)) try { fs.renameSync(old, place); return false; } catch { if (!isFolder(place) || !ours(old, true)) return false; } // another start made a new one already
  remove(old);
  return true;
}
const alive = pid => { try { process.kill(pid, 0); return true; } catch (e) { return e.code !== "ESRCH"; } };
// Removes what may go. Gives the copies that went.
function sweep() {
  const went = [];
  try {
    for (const name of list(PLACE)) try {
      const dir = path.join(PLACE, name), [, kind, pid, copy] = name.match(CUT) || [];
      if (kind === "old" && copy && !alive(Number(pid)) && ours(dir, true)) drop(dir, copy);
      else if (kind === "new" && !copy && !alive(Number(pid)) && ours(dir, true)) remove(dir);
      else if (NAME.test(name) && ours(dir) && !used(name) && drop(dir, name)) went.push(path.join(dir, "hub"));
    } catch { /* the next start or close looks again */ }
    for (const file of marks()) if (gone(path.join(PLACE, path.basename(file).match(MARK)[1])) && !holds(file)) fs.rmSync(file, { force: true });
    if (list(PLACE).join() === path.basename(LINE) && isLine()) fs.rmSync(LINE, { force: true });
    for (const dir of [PLACE, path.dirname(PLACE), ...(process.env.VERA_SKILLS_DIR ? [] : [path.join(os.homedir(), ".vera")])]) fs.rmdirSync(dir); // only an empty one goes
  } catch { /* so here */ }
  return went;
}

// What a copy of the skill in `source` has to be: its files, and the plugin and the client of that folder, by the words of its own script.
function origin(source) {
  const files = sums(source), update = require(path.join(source, "scripts", "latest.cjs")).commands();
  return { root: source === SKILL ? real(ROOT) : real(path.join(source, "..", "..")), plugin: PLUGIN, client: update.match(/^(claude|codex) |/)[1] || "", update, files };
}
// The copy of the skill in `source`, made unless it is there. It throws when there can be none. `second`: the name of the version alone is taken by the
// copy of another client or account.
function make(source, second) {
  const from = origin(source), want = JSON.stringify(from), version = fs.readFileSync(path.join(source, "VERSION"), "utf8").trim();
  if (!NAME.test(version)) throw Error("its VERSION holds no version");
  const name = second ? `${version}-${sha(from.root).slice(0, 8)}` : version, dir = path.join(PLACE, name), hub = path.join(dir, "hub"), tmp = own(".new", process.pid);
  let mine;
  try {
    mine = use(name, { term: TERM });
    for (let k = 0; k < 3; k++) {
      if (isFolder(dir) && JSON.stringify(json(path.join(dir, "origin.json"))) === want && whole(hub, from.files)) return hub;
      if (!second && ![undefined, from.root].includes(json(path.join(dir, "origin.json")).root)) { fs.rmSync(mine, { force: true }); return make(source, true); }
      if (fs.lstatSync(dir, { throwIfNoEntry: false })) {
        if (!ours(dir, true)) throw Error(`${dir} is no whole copy, and something in it is not Vera's`);
        if (used(name, mine) || !drop(dir, name, mine)) throw Error(`the copy in ${dir} is not the same as ${source}, and another hub uses it`);
      }
      fs.mkdirSync(tmp), fs.writeFileSync(path.join(tmp, "origin.json"), want), fs.mkdirSync(path.join(tmp, "hub"));
      for (const f of Object.keys(from.files)) if (f.endsWith("/")) fs.mkdirSync(path.join(tmp, "hub", f)); else fs.writeFileSync(path.join(tmp, "hub", f), fs.readFileSync(path.join(source, f)));
      if (!whole(path.join(tmp, "hub"), from.files) || JSON.stringify(origin(source)) !== want) throw Error("it changed while it was read");
      modes(tmp, 0o555, 0o444);
      try { fs.renameSync(tmp, dir); return hub; } catch (e) { if (!isFolder(dir)) throw e; } // another start was first: look at its copy
      remove(tmp);
    }
    throw Error(`${dir} changes all the time`);
  } catch (e) { if (mine) fs.rmSync(mine, { force: true }); throw e; } finally { remove(tmp); }
}
const there = skill => fs.existsSync(path.join(skill, "SKILL.md"));
// The client's folder of this skill now: the one this came from or, where an update took it, the newest version beside it.
function client() {
  const own = path.join(ROOT, "skills", "hub"), versions = path.dirname(ROOT);
  if (there(own)) return own;
  try { return list(versions).filter(parse).sort((a, b) => newer(parse(a), parse(b)) ? -1 : 1).map(v => path.join(versions, v, "skills", "hub")).find(there) || null; } catch { return null; }
}

const say = (code, ...lines) => { console.log(lines.map(l => l.replace(/\s*\n\s*/g, " ")).join("\n")); process.exitCode = code; };
function start(text) {
  let copy, folder = SKILL, why = `the copy in ${SKILL} is damaged`;
  if (ORIGIN) { // run again from the copy: no change to another version in the middle of a start
    let mine; try { mine = use(nameOf(SKILL), { term: TERM }); } catch { /* it stays for as long as its other marks do */ }
    if (whole(SKILL, ORIGIN.files)) copy = SKILL; else { folder = client() || SKILL; if (mine) fs.rmSync(mine, { force: true }); }
  }
  else for (let k = 0; k < 2 && !copy; k++) {
    try { copy = make(folder); } catch (e) { why = e.message; }
    if (copy || there(folder) || !client()) break;
    folder = client(); // an update took the folder away while it was copied
  }
  const from = copy || folder, held = (text.match(/(\d+\.\d+\.\d+)(?:-[0-9a-f]{8})?\/(?:skills\/)?hub\/?$/) || [])[1];
  let version = ""; try { version = fs.readFileSync(path.join(from, "VERSION"), "utf8").trim(); } catch { /* nothing to compare */ }
  sweep();
  say(0, copy ? `copy: ${copy}` : `client: ${from}: ${why}`, ...(held && version && held !== version ? [`read: ${path.join(from, "SKILL.md")} whole, before anything else: it is ${version}, and the text this session holds is ${held}`] : []));
}
const open = (hub, closed) => { try { const s = look(hub); return s.started && s.closed === closed ? s : null; } catch { return null; } };
function hold(hub) {
  const s = open(hub, false);
  if (!s) return say(2, `refused: ${hub} holds no open hub`);
  for (const name of new Set(s.names)) if (isFolder(path.join(PLACE, name))) {
    use(name, { hub: onDisk(hub) });
    for (const f of marks(name)) { const m = json(f); if (TERM && !m.hub && m.term === TERM) fs.rmSync(f, { force: true }); }
  }
  if (s.skill && !there(s.skill)) return say(2, `refused: its state.js names ${s.skill}, which is not there`);
  say(0, s.skill ? `ok: this hub holds ${s.skill}` : "ok: this hub has no copy of its own");
}
function close(hub) {
  const s = open(hub, true);
  if (!s) return say(2, `refused: ${hub} holds no closed hub`);
  for (const f of marks()) if (json(f).hub === onDisk(hub)) fs.rmSync(f, { force: true });
  const lines = sweep().map(dir => `gone: ${dir}`);
  if (s.skill && there(s.skill)) lines.push(`stays: ${s.skill}: another hub uses it, or a session that starts one`);
  if (!there(SKILL)) lines.push(client() ? `folder: ${client()}` : "folder: none, no client holds this skill any more");
  say(0, ...(lines.length ? lines : ["ok: this hub had no copy of its own"]));
}
const [first, second, ...more] = process.argv.slice(2);
if (require.main !== module) module.exports = { PLACE, SKILL, LINE, NAME, ORIGIN, onDisk, real, isFolder, json, whole, client, nameOf, own, isLine, LINE_TEXT };
else if (first && !first.startsWith("-") && !second) start(first);
else if (["--named", "--closed"].includes(first) && second && !more.length) try { (first === "--named" ? hold : close)(path.resolve(second)); } catch (e) { say(2, `refused: ${e.message}`); }
else { console.error("usage: node owncopy.cjs <the folder the text came from> | --named <hub> | --closed <hub>"); process.exitCode = 2; }
