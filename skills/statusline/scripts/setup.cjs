"use strict";
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { isDeepStrictEqual: equal } = require("node:util");
const { withConfig } = require("./codex-config.cjs");
const { findHud } = require("./claude-hud.cjs");

const MANAGED = "vera-statusline";
const CODEX_KEYS = ["tui.status_line_provider", "mcp_servers.vera_statusline"];
const CLAUDE_KEYS = ["settings.statusLine", "hud"];
const runtimeFiles = ["style.cjs", "codex-hud.cjs", "claude-hud.cjs", "claude-filter.cjs", "claude-usage.cjs"];
function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, "utf8")); }
  catch (error) { if (error.code === "ENOENT") return fallback; throw error; }
}
function atomic(file, content, mode = 0o600) {
  let target = file;
  try { target = fs.realpathSync(file); mode = fs.statSync(target).mode & 0o777; }
  catch (error) { if (error.code !== "ENOENT") throw error; }
  const temp = target + "." + process.pid + ".tmp";
  fs.writeFileSync(temp, content, { mode, flag: "wx" });
  try { fs.renameSync(temp, target); }
  finally { fs.rmSync(temp, { force: true }); }
}
function save(file, data) {
  atomic(file, JSON.stringify(data, null, 2) + "\n");
}
function keyValue(obj, keys) {
  return keys.reduce((current, key) => current?.[key], obj) ?? null;
}
function quote(value) { return "'" + value.replaceAll("'", "'\\''") + "'"; }
// The Node an install wrote into the settings: Codex's as it is, Claude Code's as the first word quote() made of it.
function nodeOf(client, installed) {
  if (client === "codex") return installed[CODEX_KEYS[1]].command;
  return installed[CLAUDE_KEYS[0]].command.match(/^'((?:[^']|'\\'')*)'/)?.[1].replaceAll("'\\''", "'");
}
function runs(file) {
  return Boolean(file) && spawnSync(file, ["--version"], { timeout: 5000 }).status === 0;
}
function merge(base, patch) {
  const result = { ...base };
  for (const [key, value] of Object.entries(patch)) {
    result[key] = value && typeof value === "object" && !Array.isArray(value)
      ? merge(result[key], value) : value;
  }
  return result;
}
function claudeConfig(dir, fn) {
  const settingsFile = path.join(dir, "settings.json");
  const hudFile = path.join(dir, "claude-hud.json");
  const settings = readJson(settingsFile, {});
  const hud = readJson(hudFile, null);
  return fn({ "settings.statusLine": settings.statusLine ?? null, hud }, values => {
    const latest = readJson(settingsFile, {});
    if (!equal(latest.statusLine ?? null, settings.statusLine ?? null) || !equal(readJson(hudFile, null), hud))
      throw new Error("Claude settings changed during the operation; retry");
    if (values["settings.statusLine"] === null) delete latest.statusLine;
    else latest.statusLine = values["settings.statusLine"];
    if (values.hud === null) fs.rmSync(hudFile, { force: true });
    else save(hudFile, values.hud);
    save(settingsFile, latest);
  });
}
async function codexConfig(dir, fn) {
  return withConfig(dir, (user, write, effective) => fn(
    Object.fromEntries(CODEX_KEYS.map(key => [key, keyValue(user, key.split("."))])),
    write,
    effective && keyValue(effective, ["tui", "status_line_provider"]),
  ));
}
function matches(current, target, keys) {
  return keys.every(key => equal(current[key], target[key]));
}
async function main(client, action, args) {
  if (!["claude", "codex"].includes(client) || !["status", "install", "doctor", "uninstall"].includes(action)
      || args.some(arg => arg !== "--usage-bridge") || (args.length && (client !== "claude" || action !== "install")))
    throw new Error("Usage: setup.cjs <claude|codex> <status|install|doctor|uninstall> [--usage-bridge]");
  if (process.platform === "win32") throw new Error("This statusline supports macOS and Linux");
  if (Number(process.versions.node.split(".")[0]) < 22) throw new Error("Node 22 or newer is required");
  if (args.length && process.platform !== "darwin") throw new Error("The optional usage bridge requires macOS");
  const dir = path.resolve(client === "claude" ? (process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), ".claude")) :
    (process.env.CODEX_HOME || path.join(os.homedir(), ".codex")));
  const runtime = path.join(dir, MANAGED);
  const stateFile = path.join(runtime, "state.json");
  if (!fs.existsSync(dir)) {
    if (action !== "install") { console.log("not installed: client configuration directory does not exist"); return; }
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  }
  const state = readJson(stateFile, null);
  if (state && (state.client !== client || !state.previous || !state.installed)) throw new Error("Invalid Vera installation state");
  if (action === "install" && client === "claude") {
    const [major, minor] = process.versions.node.split(".").map(Number);
    if (major === 22 && minor < 18) throw new Error("Claude HUD requires Node 22.18 or newer");
    if (!findHud(dir)) throw new Error("Claude HUD 0.23.0 or newer is missing; install claude-hud@claude-hud first");
  }
  const keys = client === "claude" ? CLAUDE_KEYS : CODEX_KEYS;
  const config = client === "claude" ? claudeConfig : codexConfig;
  const bridge = args.includes("--usage-bridge") || !!state?.bridge;
  return config(dir, async (current, write, effectiveProvider) => {
    if (action === "status" || action === "doctor") {
      if (!state) { console.log("not installed: use install to enable Vera statusline"); return; }
      const runtimeOk = runtimeFiles.every(file => fs.existsSync(path.join(runtime, file)));
      const configOk = matches(current, state.installed, keys);
      const effectiveOk = client !== "codex" || effectiveProvider === undefined || equal(effectiveProvider, state.installed[CODEX_KEYS[0]]);
      const dependencyOk = client !== "claude" || !!findHud(dir);
      const rendererOk = runtimeOk && (client === "codex" ? require(path.join(runtime, "codex-hud.cjs")).respond("tools/list", {}).tools.length === 1 :
        dependencyOk);
      if (!runtimeOk || !configOk || !effectiveOk || !dependencyOk || !rendererOk)
        throw new Error(`doctor: runtime=${runtimeOk}, settings=${configOk}, effective=${effectiveOk}, dependency=${dependencyOk}, renderer=${rendererOk}`);
      const node = nodeOf(client, state.installed);
      if (!runs(node)) throw new Error(`doctor: the Node that starts the statusline is gone or cannot run (${node ?? "no path in the settings"}); run install again`);
      console.log(`ok: Vera statusline is installed for ${client}${state.bridge ? " (usage bridge enabled)" : ""}`);
      return;
    }
    if (!state && action === "uninstall") { console.log("not installed: nothing to restore"); return; }
    if (state && !keys.every(key =>
      equal(current[key], state.installed[key]) || equal(current[key], state.previous[key]) ||
      (state.pending && equal(current[key], state.pending[key]))))
      throw new Error("Statusline settings changed independently; resolve the conflict before continuing");
    if (action === "uninstall") {
      await write(state.previous);
      for (const file of [...runtimeFiles, "state.json"]) fs.rmSync(path.join(runtime, file), { force: true });
      if (!fs.readdirSync(runtime).length) fs.rmdirSync(runtime);
      console.log("ok: previous statusline settings restored");
      return;
    }
    if (!state && fs.existsSync(runtime) && fs.readdirSync(runtime).length)
      throw new Error("Vera runtime folder already contains files without installation state");
    fs.mkdirSync(runtime, { recursive: true, mode: 0o700 });
    const previous = state?.previous || current;
    let installed;
    if (client === "claude") {
      const command = [process.execPath, path.join(runtime, "claude-hud.cjs"), ...(bridge ? ["--usage-bridge"] : [])].map(quote).join(" ");
      const preset = require("./claude-preset.json");
      preset.display.externalUsagePath = path.join(dir, "hud-usage.json");
      installed = { "settings.statusLine": { type: "command", command }, hud: merge(previous.hud, preset) };
    } else {
      installed = {
        [CODEX_KEYS[0]]: { server: "vera_statusline", tool: "statusline" },
        [CODEX_KEYS[1]]: { command: process.execPath, args: [path.join(runtime, "codex-hud.cjs")] },
      };
    }
    // Save both sides before mutation so an interrupted installation can be retried or restored.
    save(stateFile, { client, previous, installed, bridge, pending: current });
    for (const file of runtimeFiles) atomic(path.join(runtime, file), fs.readFileSync(path.join(__dirname, file)));
    await write(installed);
    save(stateFile, { client, previous, installed, bridge });
    console.log(`ok: Vera statusline installed for ${client}; open a fresh session to load it`);
  });
}
if (require.main === module) main(process.argv[2], process.argv[3] || "status", process.argv.slice(4)).catch(error => {
  console.error("error: " + error.message);
  process.exitCode = 1;
});
module.exports = { main };
