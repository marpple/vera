#!/usr/bin/env node
"use strict";
// What a hub that has no state.js does first while a newer version is out (update.md, "Before a new hub starts"). It installs nothing and opens
// nothing: it says what is to be done, and afterwards whether it was.
//   node <this skill's folder>/scripts/updatefirst.cjs <hub root> [--again]
// Prints nothing where latest.cjs does (no newer version, no answer, VERA_UPDATE_CHECK=0): the hub starts. Otherwise its first word is one of:
//   install:    `run:` has the commands that update this plugin in each scope that is behind here, and `then:` the check to run after them
//   installed:  it is there, also when another session put it there. Only a new session is missing, and `then:` waits for that one
//   failed:     nothing may start. `by hand:` has the commands for the developer. Also where an update was installed and this session still runs the
//               old version: a second try is the developer's to ask for (--again), or sessions could install and open the next one for ever
//   ask:        and the `update:` line: an update in Codex takes the old copy from every hub at once and another hub is open, or no client
//               installed this copy, so none updates it
// The two checks run from a copy in the user's cache folder, since Codex takes this skill's folder away with the update:
//   --installed  installed: once every install that a session here loads holds the version, by the client's record and the VERSION in the folder it
//                names; else failed:
//   --started <version>  waits VERA_UPDATE_STARTED_MS (100 s) for a session on that version to run this script: started:, no sign:, or failed: when
//                that session runs the old version
// update.json beside that copy is the record: { version, root, cwd, codex, run, installedAt, seen }. `seen` is what the next session to start ran:
// "new", the version or a later one, or "old".
// Exit 0; 1 with failed: and no sign:; 2 with the usage.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createHash } = require("node:crypto");
const { execFileSync } = require("node:child_process");
const { parse, newer, ownVersion, commands } = require("./latest.cjs");

const ID = "vera-canary@mco", ROOT = path.join(__dirname, "..", "..", ".."), COPIED = ownVersion() === null; // the copy has no VERSION above it
const xdg = process.env.XDG_CACHE_HOME, caches = process.env.VERA_CACHE_DIR || (xdg && path.isAbsolute(xdg) ? xdg : process.platform === "darwin" ? path.join(os.homedir(), "Library", "Caches")
  : process.platform === "win32" && process.env.LOCALAPPDATA ? process.env.LOCALAPPDATA : path.join(os.homedir(), ".cache"));
// One folder for each install: the name of the one that holds its versions is the same before and after the update.
const DIR = COPIED ? __dirname : path.join(caches, "vera-update", createHash("sha256").update(path.dirname(ROOT)).digest("hex").slice(0, 16));
const RECORD = path.join(DIR, "update.json");
const read = () => { try { return JSON.parse(fs.readFileSync(RECORD, "utf8")); } catch { return null; } };
// In place whole: a check that waits reads it meanwhile.
const write = record => { const t = `${RECORD}.${process.pid}`; fs.writeFileSync(t, JSON.stringify(record)); fs.renameSync(t, RECORD); };
const say = (code, ...lines) => { console.log(lines.join("\n")); process.exitCode = code; };
const quote = p => `'${p.replaceAll("'", "'\\''")}'`, check = flag => `then: node ${quote(path.join(DIR, "updatefirst.cjs"))} ${flag}`;
const real = p => { try { return fs.realpathSync(p); } catch { return path.resolve(p); } };
const list = dir => { try { return fs.readdirSync(dir); } catch { return []; } };
const failed = (why, run) => say(1, `failed: ${why}`, `by hand: ${run}`);

// The installs that a session in this folder loads, [{ scope, version }], with no version where its skill cannot be read. Both clients keep a
// version at <home>/plugins/cache/<marketplace>/<plugin>/<version>: Codex loads the newest there, Claude Code what its record names for a scope.
function installs({ root, cwd, codex }) {
  const held = dir => { try { return parse(fs.readFileSync(path.join(dir, "skills", "hub", "VERSION"), "utf8")); } catch { return null; } }, versions = path.dirname(root);
  if (codex) return list(versions).filter(parse).sort((a, b) => newer(parse(a), parse(b)) ? -1 : 1).slice(0, 1).map(name => ({ scope: "", version: held(path.join(versions, name)) }));
  try {
    const { plugins } = JSON.parse(fs.readFileSync(path.join(versions, "..", "..", "..", "installed_plugins.json"), "utf8"));
    return plugins[ID].filter(p => !p.projectPath || real(p.projectPath) === real(cwd)).map(p => ({ scope: /^(managed|project|local)$/.test(p.scope) ? p.scope : "user", version: held(String(p.installPath)) }));
  } catch { return []; }
}
const behind = record => installs(record).filter(i => !i.version || newer(parse(record.version), i.version));
function installed(record) {
  write({ ...record, installedAt: new Date().toISOString(), seen: undefined });
  say(0, `installed: ${record.version}`, check(`--started ${record.version}`));
}

// The folders of the open hubs on this computer, in the workspaces of this repository, of Orca and of the Claude app. What cannot be read may be one.
function openHubs(root) {
  const spaces = [path.resolve(root, "..", ".."), path.join(os.homedir(), "orca", "workspaces"), path.join(os.homedir(), ".vera", "workspaces")];
  const roots = new Set([root, ...spaces.flatMap(s => list(s).map(repo => path.join(s, repo, path.basename(root))))].filter(r => fs.existsSync(r)).map(real));
  return [...roots].flatMap(r => {
    try { return execFileSync(process.execPath, [path.join(__dirname, "findhub.cjs"), r], { encoding: "utf8" }).split("\n").filter(l => /^(open|saved|unreadable): /.test(l)).map(l => l.replace(/^\w+: /, "")); }
    catch { return [r]; }
  });
}

function start(root, again) {
  const line = execFileSync(process.execPath, [path.join(__dirname, "latest.cjs")], { encoding: "utf8" }).trim(), was = read(), own = ownVersion().trim();
  const old = was && newer(parse(was.version), parse(own)), passed = old && was.installedAt && was.seen !== "new"; // an update this session should be running
  const mark = seen => { try { write({ ...was, seen }); } catch { /* the session that waits for it says that it saw no sign */ } };
  if (was && !old && was.seen !== "new") mark("new");
  if (!line) return;
  const version = line.match(/^update: \D*(\d+\.\d+\.\d+) is out/)[1], codex = commands().startsWith("codex ");
  if (ROOT.split(path.sep).slice(-5, -3).join("/") !== "plugins/cache") return say(0, `ask: no client installed the copy in ${real(ROOT)}, so none updates it`, line);
  const open = codex ? openHubs(root) : [];
  if (open.length) return say(0, `ask: an update in Codex takes the old copy away from every hub at once, and another hub is open: ${open.join(", ")}`, line);
  if (passed && !again) { mark("old"); return failed(`${was.version} was installed at ${was.installedAt}, and this session still runs ${own}, from ${real(ROOT)}`, was.run); }
  const record = { version, root: ROOT, cwd: process.cwd(), codex }, late = behind(record), [refresh, update] = commands().split(" && ");
  record.run = codex || !late.length ? commands() : [refresh, ...[...new Set(late.map(i => i.scope))].map(scope => `${update} --scope ${scope}`)].join(" && ");
  try {
    fs.mkdirSync(DIR, { recursive: true });
    for (const name of ["updatefirst.cjs", "latest.cjs"]) fs.copyFileSync(path.join(__dirname, name), path.join(DIR, name));
    write(record);
  } catch (e) { return failed(`${version} is out, and the record that keeps an update from running for ever cannot be written (${e.code || e.message})`, record.run); }
  if (!late.length && installs(record).length) return installed(record);
  say(0, `install: ${version} is out, and this session runs ${own}`, `run: ${record.run}`, check("--installed"));
}

// A record of another version is a sign too: a release came out meanwhile, and the new session installs that one in turn.
function started(version) {
  for (const end = Date.now() + (Number(process.env.VERA_UPDATE_STARTED_MS) || 100000); ;) {
    const record = read();
    if (!record || record.seen === "new" || record.version !== version) return say(0, "started: a session on the new version runs");
    if (record.seen === "old") return failed("the new session still runs the old version, and says so itself", record.run);
    if (Date.now() > end) return say(1, `no sign: no session on ${record.version} has started yet`);
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 200);
  }
}

const [first, second, ...more] = process.argv.slice(2), record = COPIED && read();
if (!COPIED && first && !first.startsWith("-") && (!second || second === "--again") && !more.length) start(path.resolve(first), Boolean(second));
else if (COPIED && first === "--started" && parse(second) && !more.length) started(second);
else if (record && first === "--installed" && !second) {
  const all = installs(record), late = behind(record);
  if (all.length && !late.length) installed(record);
  else failed(`${record.version} is not installed: ${late.map(i => `${i.scope || "the client"} holds ${i.version ? i.version.join(".") : "a copy that cannot be read"}`).join(", ") || "the client names no install"}`, record.run);
} else { console.error("usage: node updatefirst.cjs <hub root> [--again]; the copy it names after `then:` takes --installed or --started <version>"); process.exitCode = 2; }
