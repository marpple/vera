#!/usr/bin/env node
"use strict";
// Tells a hub that starts or resumes that a newer Vera is out (SKILL.md, "A newer Vera"). Installs nothing.
//   node <this skill's folder>/scripts/latest.cjs
// This copy's version is ../VERSION, which a test keeps equal to `version` in plugin.json: an install made with
// `npx skills` holds only this skill's folder. The latest is `version` in .claude-plugin/plugin.json on main, the file
// installs read.
// Prints one line, "update: Vera Canary <latest> is out; this hub runs <this>. Update with: <commands for this install>", when
// the latest is greater. Otherwise it prints nothing: this copy is current or ahead, either version cannot be read, the
// lookup fails or outlives its timeout, or VERA_UPDATE_CHECK=0, which skips the lookup. Every outcome exits 0.
//   VERA_CANARY_LATEST_URL: where to read the latest plugin.json (tests); VERA_UPDATE_TIMEOUT_MS: the cap, 2000 by default.
const fs = require("node:fs");
const path = require("node:path");

const URL_DEFAULT = "https://raw.githubusercontent.com/marpple/vera/main/canary/.claude-plugin/plugin.json";
const VERSION = path.join(__dirname, "..", "VERSION");
// A copy that a hub made for itself (owncopy.cjs) has origin.json beside it: it names the plugin's folder in its client, which may be gone by now, and
// the commands that update it there.
const ORIGIN = (() => { try { const o = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "..", "origin.json"), "utf8")); return o.root && o.update ? o : null; } catch { return null; } })();
const PLUGIN_ROOT = ORIGIN ? ORIGIN.root : path.join(__dirname, "..", "..", "..");
const MAX_BYTES = 64 * 1024;

// [major, minor, patch] of an x.y.z string, or null.
function parse(v) {
  const m = typeof v === "string" && v.trim().match(/^v?(\d+)\.(\d+)\.(\d+)$/);
  return m ? m.slice(1, 4).map(Number) : null;
}
const newer = (a, b) => { for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i]; return false; };

// The text of ../VERSION, or null.
function ownVersion() {
  try { return fs.readFileSync(VERSION, "utf8"); } catch { return null; }
}

// Whether Codex keeps this copy. Both clients keep one at <home>/plugins/cache/<marketplace>/<plugin>/<version>. The
// install record is Codex's alone, but it stands at the marketplace's root, so only a plugin that is that root has it.
// Claude Code keeps its two records beside its cache; a Codex home holds config.toml, under any CODEX_HOME. A layout
// that is neither is told by a `.codex` folder in the path.
function fromCodex(has) {
  if (has(".codex-marketplace-install.json")) return true;
  const plugins = "../../../..", dirs = PLUGIN_ROOT.split(path.sep);
  if (has(`${plugins}/installed_plugins.json`) && has(`${plugins}/known_marketplaces.json`)) return false;
  const cached = dirs.slice(-5, -3).join("/") === "plugins/cache";
  return (cached && has(`${plugins}/../config.toml`)) || dirs.includes(".codex");
}

// The commands that update the install this copy runs from. Both clients keep .claude-plugin; `npx skills` copies only
// the skill folder.
function commands() {
  if (ORIGIN) return ORIGIN.update;
  const has = f => { try { return fs.existsSync(path.join(PLUGIN_ROOT, f)); } catch { return false; } };
  if (has(".claude-plugin/plugin.json")) {
    return fromCodex(has) ? "codex plugin marketplace upgrade mco && codex plugin add vera-canary@mco"
      : "claude plugin marketplace update mco && claude plugin update vera-canary@mco";
  }
  return "update vera-canary through the mco marketplace";
}

// The version in the plugin.json at `url`, or null on any failure or after `ms`.
function latest(url, ms) {
  return new Promise(resolve => {
    let done = false;
    const finish = v => { if (!done) { done = true; clearTimeout(timer); resolve(v); } };
    const timer = setTimeout(() => { finish(null); if (req) req.destroy(); }, ms);
    let req;
    try {
      const client = url.startsWith("http://") ? require("node:http") : require("node:https");
      req = client.get(url, { headers: { "user-agent": "vera-hub" } }, res => {
        if (res.statusCode !== 200) { res.resume(); return finish(null); } // a redirect too: raw files on main do not redirect
        let body = "";
        res.setEncoding("utf8");
        res.on("data", chunk => { body += chunk; if (body.length > MAX_BYTES) { req.destroy(); finish(null); } });
        res.on("end", () => { try { finish(JSON.parse(body).version); } catch { finish(null); } });
        res.on("error", () => finish(null));
      });
      req.on("error", () => finish(null));
    } catch { finish(null); }
  });
}

async function main() {
  if (process.env.VERA_UPDATE_CHECK === "0") return "";
  const own = ownVersion();
  const mine = parse(own);
  if (!mine) return "";
  const ms = Math.min(Math.max(Number(process.env.VERA_UPDATE_TIMEOUT_MS) || 2000, 1), 60000);
  const theirs = await latest(process.env.VERA_CANARY_LATEST_URL || URL_DEFAULT, ms);
  const top = parse(theirs);
  if (!top || !newer(top, mine)) return "";
  return `update: Vera Canary ${top.join(".")} is out; this hub runs ${mine.join(".")}. Update with: ${commands()}\n`;
}

// doctor.cjs requires this file for the lookup and the commands: only a run of the file itself prints.
if (require.main === module) {
  process.stdout.on("error", () => process.exit(0)); // a reader that went away
  main().catch(() => "").then(text => {
    if (text) process.stdout.write(text, () => process.exit(0));
    else process.exit(0);
  });
}
module.exports = { parse, newer, ownVersion, commands, latest, URL_DEFAULT, ROOT: PLUGIN_ROOT, ORIGIN };
