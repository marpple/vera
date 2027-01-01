#!/usr/bin/env node
"use strict";
// What a hub that has no state.js does first while a newer version is out (update.md, "Before a new hub starts"). It installs nothing and opens
// nothing: it says what is to be done, and afterwards whether it was.
//   node <this skill's folder>/scripts/updatefirst.cjs <hub root> [--again]
// Prints nothing where latest.cjs does (no newer version, no answer, VERA_UPDATE_CHECK=0): the hub starts. Otherwise its first word is one of:
//   install:    `run:` has the commands that update this plugin in each scope that is behind here, and `then:` the check to run after them
//   installed:  it is there, also when another session put it there. Only a new session is missing, and `then:` waits for that one
//   failed:     nothing may start. `by hand:` has the commands for the developer. Also where an update was installed and this session, which began
//               after that, still runs the old version, or nothing says when it began: a second try is the developer's to ask for (--again), or
//               sessions could install and open the next one for ever
//   ask:        and the `update:` line: an update in Codex takes the old copy from every hub that has none of its own and such a hub is open, or no client
//               installed this copy. `run:` and `then:` are for a yes: they prove that update as any other
// The two checks run from a copy in the user's cache folder, since Codex takes this skill's folder away with the update:
//   --installed  installed: once every install that a session here loads holds the version, by the client's record and the VERSION in the folder it
//                names; else failed:
//   --started <version> <since>  waits VERA_UPDATE_STARTED_MS (100 s) for a session that runs this script after that moment: started: when it is on
//                that version, failed: when it runs the old one, no sign: when none came
// update.json beside that copy is the record, one for each install and repository: { version, root, cwd, codex, bare, hand, installedAt, opened, by,
// seen }. `opened` is when `installed:` was said last and `by` the client it was said to; `seen` is when a new session last ran the script, on the
// new version or a later one (`new`) and on the old one (`old`).
// Exit 0; 1 with failed: and no sign:; 2 with the usage.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createHash } = require("node:crypto");
const { execFileSync } = require("node:child_process");
const { parse, newer, ownVersion, commands, ROOT: FROM } = require("./latest.cjs"); // ROOT: the install that a hub's own copy came from

const ID = "vera-canary@mco", ROOT = FROM || path.join(__dirname, "..", "..", ".."), COPIED = ownVersion() === null; // the copy has no VERSION above it
const xdg = process.env.XDG_CACHE_HOME, caches = process.env.VERA_CACHE_DIR || (xdg && path.isAbsolute(xdg) ? xdg : process.platform === "darwin" ? path.join(os.homedir(), "Library", "Caches")
  : process.platform === "win32" && process.env.LOCALAPPDATA ? process.env.LOCALAPPDATA : path.join(os.homedir(), ".cache"));
const real = p => { try { return fs.realpathSync(p); } catch { return path.resolve(p); } };
const printed = (command, ...args) => execFileSync(command, args, { encoding: "utf8", timeout: 15000, killSignal: "SIGKILL", stdio: ["ignore", "pipe", "ignore"], env: { ...process.env, LC_ALL: "C", TZ: "UTC" } });
// The folders of this repository's checkouts, the main one first. Claude Code loads what a project installed in its linked worktrees too.
function checkouts(cwd) {
  try { return printed("git", "-C", cwd, "worktree", "list", "--porcelain").split("\n").filter(l => l.startsWith("worktree ")).map(l => real(l.slice(9))); } catch { return [real(cwd)]; }
}
// The folder that holds an install's versions has the same name before and after the update.
const DIR = COPIED ? __dirname : path.join(caches, "vera-update", createHash("sha256").update(`${path.dirname(ROOT)}\n${checkouts(process.cwd())[0]}`).digest("hex").slice(0, 16));
const RECORD = path.join(DIR, "update.json");
const read = () => { try { const r = JSON.parse(fs.readFileSync(RECORD, "utf8")); return parse(r.version) && r.root && r.cwd && r.hand ? r : null; } catch { return null; } };
// In place whole: a check that waits reads it meanwhile.
const write = record => { const t = `${RECORD}.${process.pid}`; fs.writeFileSync(t, JSON.stringify(record)); fs.renameSync(t, RECORD); };
const say = (code, ...lines) => { console.log(lines.join("\n")); process.exitCode = code; };
const quote = p => `'${p.replaceAll("'", "'\\''")}'`, check = flag => `then: node ${quote(path.join(DIR, "updatefirst.cjs"))} ${flag}`;
const list = dir => { try { return fs.readdirSync(dir); } catch { return []; } };
const failed = (why, hand) => say(1, `failed: ${why}`, `by hand: ${hand}`);

// The client this session runs in, { at, id }: when its process began, in whole seconds. null when nothing says it: ps gives no answer, no process
// above this one is a client's, or it is a Codex server, which began before the sessions it serves.
function client() {
  try {
    for (let pid = process.ppid, k = 0; pid > 1 && k < 12; k++) {
      const [, parent, born, command] = printed("ps", "-o", "ppid=,lstart=,comm=", "-p", String(pid)).match(/^\s*(\d+)\s+(\w+\s+\w+\s+\d+\s+[\d:]+\s+\d+)\s+(.*)/);
      const words = () => printed("ps", "-o", "command=", "-p", String(pid)).trim(), name = /^(node|bun)$/.test(path.basename(command)) ? path.basename(words().split(/\s+/)[1] || "") : path.basename(command);
      if (/^(claude|codex)([^a-z]|$)/.test(name)) return /\s(app-server|exec-server|remote-control)(\s|$)/.test(words()) ? null : { at: Date.parse(`${born} UTC`), id: `${pid} ${born}` };
      pid = Number(parent);
    }
  } catch { /* nothing says it */ }
  return null;
}

// The installs that a session in this folder loads, [{ scope, dir, version }]: `dir` is the folder a project installed it for, and no version says that its
// skill cannot be read. Both clients keep a version at <home>/plugins/cache/<marketplace>/<plugin>/<version>: Codex loads the
// newest there, Claude Code what its record names for a scope.
function installs({ root, cwd, codex, bare }) {
  const held = dir => { try { return parse(fs.readFileSync(path.join(dir, "skills", "hub", "VERSION"), "utf8")); } catch { return null; } }, versions = path.dirname(root);
  if (bare) return [{ scope: "this copy", version: held(root) }];
  if (codex) return list(versions).filter(parse).sort((a, b) => newer(parse(a), parse(b)) ? -1 : 1).slice(0, 1).map(name => ({ scope: "", version: held(path.join(versions, name)) }));
  try {
    const { plugins } = JSON.parse(fs.readFileSync(path.join(versions, "..", "..", "..", "installed_plugins.json"), "utf8")), here = [real(cwd), ...checkouts(cwd)].filter(d => fs.existsSync(d));
    return plugins[ID].filter(p => !p.projectPath || here.includes(real(p.projectPath)))
      .map(p => ({ scope: /^(managed|project|local)$/.test(p.scope) ? p.scope : "user", dir: p.projectPath || "", version: held(String(p.installPath)) }));
  } catch { return []; }
}
const behind = record => installs(record).filter(i => !i.version || newer(parse(record.version), i.version));
function installed(record) {
  const now = new Date();
  write({ ...record, installedAt: record.installedAt || now.toISOString(), opened: +now, by: (client() || {}).id });
  say(0, `installed: ${record.version}`, check(`--started ${record.version} ${+now}`));
}

// Whether a hub runs from a copy of its own that is there: its state.js names it as `skill`, and no update takes that away.
function ownCopy(hub) {
  const { topFields } = require("./statefile.cjs"), file = ["state.js", "state.good.js"].map(f => path.join(hub, f)).find(f => fs.existsSync(f));
  try { const { skill } = topFields(fs.readFileSync(file, "utf8"), ["skill"]); return path.isAbsolute(skill) && fs.existsSync(path.join(skill, "SKILL.md")); } catch { return false; }
}
// The folders of the open hubs on this computer that an update can take the old copy from, in the workspaces of this repository, of Orca and of the
// Claude app. What cannot be read may be one.
function openHubs(root) {
  const spaces = [path.resolve(root, "..", ".."), path.join(os.homedir(), "orca", "workspaces"), path.join(os.homedir(), ".vera", "workspaces")];
  const roots = new Set([root, ...spaces.flatMap(s => list(s).map(repo => path.join(s, repo, path.basename(root))))].filter(r => fs.existsSync(r)).map(real));
  return [...roots].flatMap(r => {
    try { return execFileSync(process.execPath, [path.join(__dirname, "findhub.cjs"), r], { encoding: "utf8" }).split("\n").filter(l => /^(open|saved|unreadable): /.test(l)).map(l => l.replace(/^\w+: /, "")).filter(hub => !ownCopy(hub)); }
    catch { return [r]; }
  });
}

function start(root, again) {
  const line = execFileSync(process.execPath, [path.join(__dirname, "latest.cjs")], { encoding: "utf8" }).trim(), was = read(), own = ownVersion().trim();
  const old = was && newer(parse(was.version), parse(own)), seen = (was && was.seen) || {};
  const mark = kind => { try { write({ ...was, seen: { ...seen, [kind]: Date.now() } }); } catch { /* the session that waits for it says that it saw no sign */ } };
  if (was && !old) mark("new");
  if (!line) return;
  const version = line.match(/^update: \D*(\d+\.\d+\.\d+) is out/)[1], codex = commands().startsWith("codex "), bare = ROOT.split(path.sep).slice(-5, -3).join("/") !== "plugins/cache";
  // The update was installed, and no session has run it since `installed:` was said: this may be the one that was opened for it.
  if (old && was.installedAt && !(seen.new > was.opened) && !again) {
    const me = client(), second = Math.floor(Date.parse(was.installedAt) / 1000) * 1000;
    if (me && me.at > second) mark("old");
    // One that began before the install goes on below, but only once in a row: a client that serves several sessions would open them for ever.
    if (!me || me.at >= second || me.id === was.by) return failed(`${was.version} was installed at ${was.installedAt}, and this session still runs ${own}, from ${real(ROOT)}`, was.hand);
  }
  const record = { ...(was && was.version === version ? was : {}), version, root: ROOT, cwd: process.cwd(), codex, bare }, late = behind(record), [refresh, update] = commands().split(" && ");
  // An update for a project works only in the folder it was installed for. `run:` runs in this one, and `by hand:` in a terminal that may be anywhere.
  const each = (of, here) => (codex || bare || !of.length ? commands() : [refresh, ...new Set(of.map(i => (i.dir && real(i.dir) !== here ? `(cd ${quote(i.dir)} && ${update} --scope ${i.scope})` : `${update} --scope ${i.scope}`)))].join(" && "));
  record.hand = each(late.length ? late : installs(record));
  try {
    fs.mkdirSync(DIR, { recursive: true });
    for (const name of ["updatefirst.cjs", "latest.cjs"]) fs.writeFileSync(path.join(DIR, `${name}.${process.pid}`), fs.readFileSync(path.join(__dirname, name))), fs.renameSync(path.join(DIR, `${name}.${process.pid}`), path.join(DIR, name)); // over a read-only one too
    write(record);
  } catch (e) { return failed(`${version} is out, and the record that keeps an update from running for ever cannot be written (${e.code || e.message})`, record.hand); }
  const open = codex && !bare ? openHubs(root) : [];
  const why = bare ? `no client installed the copy in ${real(ROOT)}, so a client's update may not reach it` : open.length ? `an update in Codex takes the old copy away from every hub that has none of its own, and another hub is open: ${open.join(", ")}` : "";
  if (!why && !late.length && installs(record).length) return installed(record);
  say(0, ...(why ? [`ask: ${why}`, line] : [`install: ${version} is out, and this session runs ${own}`]), `run: ${each(late, real(record.cwd))}`, check("--installed"));
}

// A record of a later version is a sign too: a release came out meanwhile, and the new session installs that one in turn.
function started(version, since) {
  for (const end = Date.now() + (Number(process.env.VERA_UPDATE_STARTED_MS) || 100000); ;) {
    const record = read(), { seen = {} } = record || {};
    if (seen.new > since || (record && newer(parse(record.version), parse(version)))) return say(0, "started: a session on the new version runs");
    if (seen.old > since) return failed("the new session still runs the old version, and says so itself", record.hand);
    if (Date.now() > end) return say(1, `no sign: no session on ${version} has started yet`);
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 200);
  }
}

const [first, second, ...more] = process.argv.slice(2), record = COPIED && read();
if (!COPIED && first && !first.startsWith("-") && (!second || second === "--again") && !more.length) start(path.resolve(first), Boolean(second));
else if (COPIED && first === "--started" && parse(second) && Number(more[0]) && more.length === 1) started(second, Number(more[0]));
else if (COPIED && first === "--installed" && !second && !record) say(1, "failed: the record of this update cannot be read: start again");
else if (COPIED && first === "--installed" && !second) {
  const all = installs(record), late = behind(record);
  if (all.length && !late.length) installed(record);
  else failed(`${record.version} is not installed: ${late.map(i => `${i.scope || "the client"} holds ${i.version ? i.version.join(".") : "a copy that cannot be read"}`).join(", ") || "the client names no install"}`, record.hand);
} else { console.error("usage: node updatefirst.cjs <hub root> [--again]; the copy it names after `then:` takes --installed or --started <version> <since>"); process.exitCode = 2; }
