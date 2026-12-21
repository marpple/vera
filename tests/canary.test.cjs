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
  assert.match(read("skills/hub/SKILL.md"), /scripts\/findhub\.cjs <root>\/_hub\/`/);
  for (const file of ["SKILL.md", "references/cleanup.md", "references/staging.md"]) {
    assert.match(hub(file), /scripts\/findhub\.cjs <root>\/_hub-canary\/`/);
    assert.doesNotMatch(hub(file), /findhub\.cjs <root>\/_hub\b(?!-canary\/)/);
  }
  assert.match(hub("templates/sync.cjs"), /"vera-canary-hubs"/);
  assert.doesNotMatch(read("skills/hub/templates/walkthrough.html"), /reviewDock/);
  assert.match(hub("templates/walkthrough.html"), /reviewDock/);
  for (const file of ["dashboard.html", "walkthrough.html"]) assert.match(hub("templates/" + file), /VERA CANARY/);
});

test("the preview dashboard keeps its header in view and the stable one stays as it is", () => {
  const page = hub("templates/dashboard.html");
  assert.match(page, /<header class="top"><div class="identity">/);
  assert.match(page, /\.top \{ position: sticky; top: 0;/);
  // The three figures of the run sit in the header: progress, reached steps, merged pull requests.
  assert.match(page, /<b class="pct" aria-hidden="true">\$\{esc\(pct\)\}%<\/b>\$\{figs\}/);
  // A short window gives the header up, and a jump inside the page lands below it.
  assert.match(page, /@media \(max-height: 560px\) \{ \.top \{ position: static; \} \}/);
  assert.match(page, /scrollPaddingTop/);
  // Nothing in the header is cut with an ellipsis: a narrow side panel wraps it.
  const css = page.split("\n").filter(line => /^\.(top|identity|pulse|hero|pct|figs|next|prog)\b/.test(line)).join("\n");
  assert.doesNotMatch(css, /text-overflow|overflow: hidden/);
  assert.doesNotMatch(read("skills/hub/templates/dashboard.html"), /class="top"|position: sticky/);
});

test("the preview dashboard's status block keeps one height per stage and says nothing when nothing is asked", () => {
  const page = hub("templates/dashboard.html");
  // A narrow window gives every stage a row of the shared grid; a wide one gives every stage a column of one row.
  assert.match(page, /\.stage \{ grid-column: 1 \/ -1; display: grid; grid-template-columns: subgrid;/);
  assert.match(page, /@media \(min-width: 860px\) \{\n  \.stages \{ grid-template-columns: none; grid-auto-flow: column; grid-auto-columns: minmax\(0, 1fr\);/);
  // The headline already says the developer has nothing to do, so no box repeats it.
  assert.doesNotMatch(page, /calm/);
  assert.match(page, /\.refs a \{ border: 1px solid var\(--line\);/);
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

test("the packaged preview matches shared files and the selected experiments", () => {
  execFileSync(process.execPath, ["tools/package-canary.cjs", "--check"], { cwd: root, stdio: "pipe" });
});

test("a history-free checkout detects drift and can graduate one feature at a time", t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vera-profile-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const entry of ["tools", "canary", ".claude-plugin", "skills/hub", "hooks", "LICENSE"])
    fs.cpSync(path.join(root, entry), path.join(dir, entry), { recursive: true });
  const run = (...args) => execFileSync(process.execPath, ["tools/package-canary.cjs", ...args],
    { cwd: dir, stdio: "pipe", encoding: "utf8" });
  const profilePath = path.join(dir, "tools/canary/profile.json");
  const profile = JSON.parse(fs.readFileSync(profilePath, "utf8"));
  const shared = path.join(dir, "skills/hub/scripts/statecheck.cjs");
  const original = fs.readFileSync(shared);
  fs.appendFileSync(shared, "\n// shared fix\n");
  assert.throws(() => run("--check"), /statecheck.cjs/);
  run("candidate");
  assert.match(fs.readFileSync(path.join(dir, "candidate/skills/hub/scripts/statecheck.cjs"), "utf8"), /shared fix/);
  assert.throws(() => run("candidate"), /new directory/);
  fs.writeFileSync(shared, original);
  const extra = path.join(dir, "canary/hooks/obsolete.cjs");
  fs.writeFileSync(extra, "");
  assert.throws(() => run("--check"), /obsolete.cjs/);
  fs.unlinkSync(extra);
  assert.throws(() => run("--promotion", "../other"), /Unknown feature/);
  const stableVersion = fs.readFileSync(path.join(dir, "skills/hub/VERSION"), "utf8");
  for (const name of [...profile.features]) {
    const diff = run("--promotion", name);
    assert.doesNotMatch(diff, /vera-canary|VERA CANARY|VERA_CANARY/);
    if (name === "dashboard") assert.doesNotMatch(diff, /diff --git .*\/(walkthrough.html|sync.cjs)/);
    if (name === "walkthrough") assert.doesNotMatch(diff, /diff --git .*\/dashboard.html/);
    execFileSync("git", ["apply", "--no-index", "-"], { cwd: dir, input: diff });
    profile.features = profile.features.filter(feature => feature !== name);
    fs.writeFileSync(profilePath, JSON.stringify(profile));
    run("--check");
  }
  assert.strictEqual(fs.readFileSync(path.join(dir, "skills/hub/VERSION"), "utf8"), stableVersion);
});
