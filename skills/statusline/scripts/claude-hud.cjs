"use strict";
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { spawnSync } = require("node:child_process");
const { filter } = require("./claude-filter.cjs");

function findHud(dir) {
  const cache = path.join(dir, "plugins", "cache", "claude-hud", "claude-hud");
  try {
    const versions = fs.readdirSync(cache).filter(name => /^\d+\.\d+\.\d+$/.test(name))
      .sort((a, b) => b.localeCompare(a, "en", { numeric: true }));
    for (const version of versions) {
      if (version.localeCompare("0.23.0", "en", { numeric: true }) < 0) continue;
      const hud = path.join(cache, version, "hud.mjs");
      if (fs.existsSync(hud)) return hud;
    }
  } catch {}
  return null;
}
function render(input, dir, bridge = false) {
  const hud = findHud(dir);
  if (!hud) throw new Error("Claude HUD 0.23.0 or newer is missing");
  let api = null;
  if (bridge) {
    try { api = require("./claude-usage.cjs").bridgeUsage(); } catch {}
  }
  const run = spawnSync(process.execPath, [hud], {
    input, encoding: "utf8", timeout: 15000, maxBuffer: 1024 * 1024,
    env: { ...process.env, COLUMNS: String(Math.max(20, Number(process.env.COLUMNS || 120) - 4)) },
  });
  if (run.status !== 0) throw new Error("Claude HUD renderer failed");
  return filter(run.stdout, api);
}
if (require.main === module) {
  try {
    const dir = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), ".claude");
    process.stdout.write(render(fs.readFileSync(0, "utf8"), dir, process.argv.includes("--usage-bridge")));
  } catch (error) {
    process.stdout.write(`Vera statusline: ${error.message}\n`);
  }
}
module.exports = { findHud, render };
