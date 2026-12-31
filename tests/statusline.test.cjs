"use strict";
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const scripts = path.join(__dirname, "../skills/statusline/scripts");
const { render, respond, URI } = require(path.join(scripts, "codex-hud.cjs"));
const { filter } = require(path.join(scripts, "claude-filter.cjs"));
const { bar } = require(path.join(scripts, "style.cjs"));
const { parseUsageResponse } = require(path.join(scripts, "claude-usage.cjs"));
const clean = s => s.replace(/\x1b\[[0-9;]*m/g, "");

test("Codex uses the service tier, and renders context used and quota remaining", () => {
  const snapshot = { thread: { model: { display_name: "GPT", reasoning_level: "high" },
    usage: { context: { used_percentage: 25 } } }, account: { rate_limits: [{ limit_id: "codex",
      primary_limit: { used_percent: 75, window_minutes: 300, resets_at: 3600 } }] } };
  assert.doesNotMatch(JSON.stringify(render(snapshot, 0)), /⚡/);
  snapshot.thread.model.service_tier = "fast";
  const fast = JSON.stringify(render(snapshot, 0));
  assert.match(fast, /⚡ Fast/);
  assert.match(fast, /25%/);
  assert.match(fast, /5h/);
  assert.match(fast, /\(1h\)/);
  snapshot.thread.model.service_tier = "ultrafast";
  assert.match(JSON.stringify(render(snapshot, 0)), /⚡ Ultra Fast/);
  assert.equal(respond("tools/list", {}).tools[0].name, "statusline");
  const response = respond("resources/read", { uri: URI, _meta: { "com.openai/codex-statusline-state": snapshot } });
  assert.match(response.contents[0].text, /Ultra Fast/);
});
test("Claude gauges, reset windows and optional usage reconciliation", () => {
  assert.deepEqual(bar(0, true).rgb, [62, 240, 138]);
  assert.deepEqual(bar(0, false).rgb, [255, 59, 92]);
  assert.deepEqual(bar(100, false).rgb, [62, 240, 138]);
  const input = "\x1b[2mContext\x1b[0m ▰▰▰▱▱▱▱▱▱▱ 30% │ Usage ▰▰▰▰▰▰▰▰▱▱ 80% (1d 12h)";
  const out = clean(filter(input, { five_hour: { used: 50, resets_at: Date.now() + 60000 } }));
  assert.equal(out, "Context ▰▰▱▱▱▱ 30% │ ▰▰▰▱▱▱ 50% (36h)");
  const result = parseUsageResponse({ limits: [{ kind: "weekly_scoped", percent: 13,
    resets_at: "2030-01-01", scope: { model: { display_name: "Fable" } } }] });
  assert.equal(result.scoped[0].label, "Fable");
});
// What Claude HUD 0.23.1 prints for one usage (45% of the context used, 70% of the five hours and 10% of the week left) at a
// width of 120 columns and of 76. Under 100 columns its bars have six cells or fewer in place of ten. Where they no longer
// fit on one line, their labels are padded to one width, and the bar of the five hours loses its name.
test("Claude gauges read the same in a narrow terminal, where the HUD draws short bars with padded labels", () => {
  const D = "\x1b[2m", R = "\x1b[0m", G = "\x1b[32m", B = "\x1b[94m", E = "\x1b[31m";
  const wide = `${R}${D}Context${R} ${G}▰▰▰▰▰${D}▱▱▱▱▱${R} ${G}45%${R} │ ${D}Usage${R} ${D}5h${R} ${B}▰▰▰${D}▱▱▱▱▱▱▱${R} ${B}70%${R} (1h 57m) | ${D}Weekly${R} ${E}▰▰▰▰▰▰▰▰▰${D}▱${R} ${E}10%${R} (4d 15h)`;
  const narrow = `${R}${D}Context${R} ${G}▰▰▰${D}▱▱▱${R} ${G}45%${R}\n${R}${D}Usage  ${R} ${B}▰▰${D}▱▱▱▱${R} ${B}70%${R} (1h 57m) | ${D}Weekly ${R} ${E}▰▰▰▰▰${D}▱${R} ${E}10%${R} (4d 15h)`;
  assert.equal(clean(filter(wide)), "Context ▰▰▰▱▱▱ 45% │ 5h ▰▰▰▰▱▱ 70% (1h 57m) | Weekly ▰▱▱▱▱▱ 10% (111h)");
  assert.equal(clean(filter(narrow)), "Context ▰▰▰▱▱▱ 45%\n5h ▰▰▰▰▱▱ 70% (1h 57m) | Weekly ▰▱▱▱▱▱ 10% (111h)");
  // The bridge's newer numbers reach the narrow bars too, each by its own window.
  const resets_at = Date.now() + 60000;
  assert.equal(clean(filter(narrow, { five_hour: { used: 50, resets_at }, weekly: { used: 95, resets_at } })),
    "Context ▰▰▰▱▱▱ 45%\n5h ▰▰▰▱▱▱ 50% (1h 57m) | Weekly ▰▱▱▱▱▱ 5% (111h)");
  // A HUD with a color of its own for the labels, or in one of its other languages: the context is still no usage window, so it
  // keeps its number, and its bar is red when it is nearly full.
  const full = label => filter(`${R}${label}${R} ${E}▰▰▰▰▰${D}▱${R} ${E}90%${R}`, { five_hour: { used: 95, resets_at } }), red = /\x1b\[38;2;255;89;86m▰/;
  for (const label of [`${D}Context`, "\x1b[38;5;208mContext", `${D}Contexto`, `${D}上下文`]) {
    assert.equal(clean(full(label)), `${clean(label)} ▰▰▰▰▰▱ 90%`);
    assert.match(full(label), red, label);
  }
  assert.ok(full("\x1b[38;5;208mContext").includes("\x1b[38;5;208mContext"), "the label keeps its color");
  assert.equal(clean(filter(narrow.replaceAll(D + "Weekly", "\x1b[36mWeekly"), { five_hour: { used: 95, resets_at }, weekly: { used: 20, resets_at } })).split(" | ")[1], "Weekly ▰▱▱▱▱▱ 10% (111h)");
  // With no five hours, their label leaves nothing before the week.
  assert.equal(clean(filter(`${D}Usage  ${R} ${D}Weekly${R} ${E}▰▰▰▰▰${D}▱${R} ${E}10%${R}`)), "Weekly ▰▱▱▱▱▱ 10%");
});
function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vera statusline "));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}
function call(client, dir, action, env = {}) {
  return spawnSync(process.execPath, [path.join(scripts, "setup.cjs"), client, action], {
    env: { ...process.env, ...env, CLAUDE_CONFIG_DIR: dir, CODEX_HOME: dir }, encoding: "utf8",
  });
}
function ok(run) { assert.equal(run.status, 0, run.stderr || run.stdout); }
// The settings start the statusline with the Node that ran the install, by its full path. An update of Node can remove that
// one, and the statusline is then empty: both checks say so, and an install with the Node of today repairs it. `config` is
// the client's settings file; it and Vera's record are written here as an install with another Node wrote them.
function nodeGone(client, dir, config, env) {
  const files = [config, path.join(dir, "vera-statusline", "state.json")], good = files.map(file => fs.readFileSync(file, "utf8"));
  const gone = path.join(dir, "it's gone", "node"), blocked = path.join(dir, "node that cannot run"), broken = path.join(dir, "node that ends at once");
  fs.writeFileSync(blocked, "", { mode: 0o644 });
  fs.writeFileSync(broken, "#!/bin/sh\nexit 134\n", { mode: 0o755 });
  for (const node of [gone, blocked, broken]) {
    const written = client === "claude" ? node.replaceAll("'", "'\\''") : node; // Claude Code's setting is a shell command
    files.forEach((file, i) => fs.writeFileSync(file, good[i].replaceAll(process.execPath, () => JSON.stringify(written).slice(1, -1))));
    for (const action of ["status", "doctor"]) {
      const run = call(client, dir, action, env);
      assert.deepEqual([run.status, run.stdout, run.stderr],
        [1, "", `error: doctor: the Node that starts the statusline is gone or cannot run (${node}); run install again\n`], action);
    }
  }
  ok(call(client, dir, "install", env));
  ok(call(client, dir, "doctor", env));
  assert.deepEqual(files.map(file => JSON.parse(fs.readFileSync(file))), good.map(text => JSON.parse(text)));
}
test("Claude install is repeatable, preserves settings, detects conflicts and restores", t => {
  const dir = fixture(t), settings = path.join(dir, "settings.json"), hud = path.join(dir, "claude-hud.json");
  const prior = { statusLine: { type: "command", command: "old" }, theme: "dark" };
  fs.writeFileSync(settings, JSON.stringify(prior));
  fs.writeFileSync(hud, JSON.stringify({ display: { showUsage: false }, other: true }));
  assert.match(call("claude", dir, "status").stdout, /not installed/);
  assert.notEqual(call("claude", dir, "install").status, 0);
  const plugin = path.join(dir, "plugins/cache/claude-hud/claude-hud/0.23.0");
  fs.mkdirSync(plugin, { recursive: true });
  fs.writeFileSync(path.join(plugin, "hud.mjs"), 'console.log("Usage ▰▰▰▰▰▱▱▱▱▱ 50%");');
  ok(call("claude", dir, "install"));
  ok(call("claude", dir, "install"));
  ok(call("claude", dir, "doctor"));
  nodeGone("claude", dir, settings);
  const current = JSON.parse(fs.readFileSync(settings));
  assert.equal(current.theme, "dark");
  assert.equal(JSON.parse(fs.readFileSync(hud)).other, true);
  const output = spawnSync("sh", ["-c", current.statusLine.command], {
    input: "{}", encoding: "utf8", env: { ...process.env, CLAUDE_CONFIG_DIR: dir },
  });
  assert.equal(clean(output.stdout).trim(), "▰▰▰▱▱▱ 50%");
  fs.writeFileSync(settings, JSON.stringify({ ...current, statusLine: { type: "command", command: "new" } }));
  assert.notEqual(call("claude", dir, "uninstall").status, 0);
  fs.writeFileSync(settings, JSON.stringify({ ...current, theme: "light" }));
  ok(call("claude", dir, "uninstall"));
  assert.deepEqual(JSON.parse(fs.readFileSync(settings)), { ...prior, theme: "light" });
  assert.deepEqual(JSON.parse(fs.readFileSync(hud)), { display: { showUsage: false }, other: true });
  assert.equal(fs.existsSync(path.join(dir, "vera-statusline")), false);
});
test("Codex setup via app-server preserves and restores its managed keys", t => {
  const dir = fixture(t), bin = path.join(dir, "bin"), data = path.join(dir, "fake-config.json");
  fs.mkdirSync(bin);
  const mock = `#!${process.execPath}
const fs = require("node:fs"), readline = require("node:readline");
const file = process.env.FAKE_CONFIG;
let config = JSON.parse(fs.readFileSync(file));
readline.createInterface({input:process.stdin}).on("line", line => {
  const q = JSON.parse(line); if (q.id === undefined) return;
  let result = {};
  if (q.method === "config/read") result = {config, layers:[{name:{type:"user"},config,version:"v"}]};
  if (q.method === "config/batchWrite") {
    for (const edit of q.params.edits) {
      const [a,b] = edit.keyPath.split("."); config[a] ||= {};
      if (edit.value === null) delete config[a][b]; else config[a][b] = edit.value;
    }
    fs.writeFileSync(file,JSON.stringify(config));
  }
  console.log(JSON.stringify({id:q.id,result}));
});`;
  fs.writeFileSync(path.join(bin, "codex"), mock, { mode: 0o755 });
  const previous = { tui: { status_line_provider: { server: "old", tool: "status" }, other: true },
    mcp_servers: { another: { command: "foo" } } };
  fs.writeFileSync(data, JSON.stringify(previous));
  const env = { PATH: bin + path.delimiter + process.env.PATH, FAKE_CONFIG: data };
  ok(call("codex", dir, "install", env));
  ok(call("codex", dir, "install", env));
  ok(call("codex", dir, "doctor", env));
  nodeGone("codex", dir, data, env);
  const installed = JSON.parse(fs.readFileSync(data));
  assert.equal(installed.tui.status_line_provider.server, "vera_statusline");
  assert.deepEqual(installed.mcp_servers.another, previous.mcp_servers.another);
  ok(call("codex", dir, "uninstall", env));
  assert.deepEqual(JSON.parse(fs.readFileSync(data)), previous);
});
test("the statusline skill is Stable only", () => {
  assert.equal(fs.existsSync(path.join(__dirname, "../skills/statusline/SKILL.md")), true);
  assert.equal(fs.existsSync(path.join(__dirname, "../canary/skills/statusline")), false);
});
