const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { execFileSync } = require("node:child_process");
const root = path.resolve(__dirname, "..");
const read = f => fs.readFileSync(path.join(root, f), "utf8");
const hub = f => read("canary/skills/hub/" + f);

test("Canary is a separate opt-in marketplace package and updates only itself", () => {
  const plugins = JSON.parse(read(".claude-plugin/marketplace.json")).plugins;
  assert.deepEqual(plugins.map(p => [p.name, p.source]), [["vera", "./"], ["vera-canary", "./canary"]]);
  assert.equal(JSON.parse(read("canary/.claude-plugin/plugin.json")).version, hub("VERSION").trim());
  assert.match(hub("scripts/latest.cjs"), /main\/canary\/\.claude-plugin\/plugin\.json/);
  assert.doesNotMatch(hub("scripts/latest.cjs"), /vera@mco/);
  assert.match(hub("SKILL.md"), /vera-canary:hub/);
  assert.doesNotMatch(hub("SKILL.md"), /\/_hub\//);
  assert.match(hub("SKILL.md"), /\/_hub-canary\//);
  assert.match(hub("templates/sync.cjs"), /"vera-canary-hubs"/);
  assert.doesNotMatch(read("skills/hub/templates/walkthrough.html"), /reviewDock/);
  assert.match(hub("templates/walkthrough.html"), /reviewDock/);
  for (const file of ["dashboard.html", "walkthrough.html"]) assert.match(hub("templates/" + file), /VERA CANARY/);
});

test("each compaction hook sees only its own open hubs in the same repository", t => {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "vera-channels-"));
  t.after(() => fs.rmSync(work, {recursive:true, force:true}));
  execFileSync("git", ["init", "-q", work]);
  const channels = [["", "vera-hubs"], ["canary/", "vera-canary-hubs"]];
  for (const [, name] of channels) {
    const dir = path.join(work, name);
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, "state.js"), "window.HUB_STATE = " + JSON.stringify({closed:false, hubWorktree:fs.realpathSync(work)}) + ";");
    fs.writeFileSync(path.join(work, ".git", name), dir + "\n");
  }
  for (const [prefix, name] of channels) {
    const result = execFileSync(process.execPath, [path.join(root, prefix, "skills/hub/scripts/compacted.cjs")],
      { cwd:work, input: JSON.stringify({cwd:work}), encoding:"utf8" });
    for (const [, other] of channels) assert.equal(result.includes(path.join(work, other)), other === name, result);
  }
});
