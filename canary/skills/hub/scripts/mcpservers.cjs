#!/usr/bin/env node
"use strict";
// Names the MCP servers a Claude Code session in a folder would start, for the list of an item (references/allow-list.md, "The MCP servers an
// item needs"), and starts none of them: `claude mcp list` connects to each.
//   node mcpservers.cjs <folder>       one line for each, "server: <name> (<where it is set up>)", or "none:"
// It prints the names alone, since the files it reads can hold keys: each .mcp.json from the folder up, and Claude Code's own .claude.json, where the
// servers of a project stand under its main checkout. It does not know the servers of plugins and claude.ai, which no list can name.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const say = f => e => console.error(`note: ${f} cannot be read, so its servers are not known: ${e.code || "not valid JSON"}`);
function load(f, failed) { try { return JSON.parse(fs.readFileSync(f, "utf8")) || {}; } catch (e) { if (e.code !== "ENOENT") failed(e); return {}; } }
const names = o => (o && typeof o.mcpServers === "object" ? Object.keys(o.mcpServers || {}) : []);
const above = dir => [dir, ...(path.dirname(dir) === dir ? [] : above(path.dirname(dir)))];
// The servers of .mcp.json: Claude Code asks about each one nobody answered for yet.
const project = (dir, failed = say) => [...new Set(above(path.resolve(dir)).map(d => path.join(d, ".mcp.json")).flatMap(f => names(load(f, failed(f)))))];
function own(dir) {
  const f = path.join(process.env.CLAUDE_CONFIG_DIR || os.homedir(), ".claude.json"), all = load(f, say(f));
  const git = spawnSync("git", ["-C", dir, "rev-parse", "--path-format=absolute", "--git-common-dir"], { encoding: "utf8" });
  const here = [path.resolve(dir), ...(git.status === 0 ? [path.dirname(git.stdout.trim())] : [])];
  return { mine: [...new Set(here.flatMap(d => names(all.projects?.[d])))], user: names(all) };
}
const known = dir => { const { mine, user } = own(dir); return [...project(dir, () => () => {}), ...mine, ...user]; };
if (require.main !== module) return void (module.exports = { project, known });

if (!process.argv[2]) { console.error("usage: node mcpservers.cjs <folder>"); process.exit(2); }
const { mine, user } = own(process.argv[2]), rows = [[".mcp.json", project(process.argv[2])], ["this project", mine], ["every project", user]];
const lines = rows.flatMap(([where, list]) => list.map(n => `server: ${n} (${where})`));
console.log(lines.join("\n") || "none: no MCP server is set up for this folder outside plugins and claude.ai");
