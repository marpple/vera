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
  // On the bar, merged work is yellow like the percentage, and work reached but not merged is the text colour.
  assert.match(page, /\.prog-done \{ background: var\(--clay\); \}\n\.prog-move \{ background: var\(--text\); \}/);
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

test("the preview walkthrough keeps its header in view and offers the way back as a tab, not a text link", () => {
  const page = hub("templates/walkthrough.html");
  assert.match(page, /<header class="top"><div class="trail"><a class="back" href="dashboard\.html">\$\{T\.back\}<\/a>/);
  assert.match(page, /\.top \{ position: sticky; top: 0;/);
  assert.match(page, /\.trail \{ display: flex; align-items: stretch; min-height: 54px; \}/);
  assert.match(page, /@media \(max-height: 560px\) \{ \.top \{ position: static; \} \}/);
  assert.doesNotMatch(read("skills/hub/templates/walkthrough.html"), /class="top"|class="back"/);
});

test("the preview dashboard names the feature once and lines its reference lists up in columns", () => {
  const page = hub("templates/dashboard.html");
  // The header's first line names the feature, so the headline and the meta line do not repeat it.
  assert.match(page, /const cut = String\(S\.title\) \+ ": ", bare = headline\.startsWith\(cut\) \? headline\.slice\(cut\.length\) : headline;/);
  // A headline that starts with the owner's name keeps it as written: only the all-merged sentence gets a capital.
  assert.match(page, /const head = bare !== headline && merged === prs\.length && prs\.length \? bare\.charAt\(0\)\.toUpperCase\(\) \+ bare\.slice\(1\) : bare;/);
  assert.match(page, /<h1>\$\{esc\(head\)\}<\/h1>/);
  assert.match(page, /meta: \(t, o, sha\) => `허브 → \$\{o\}/);
  assert.match(page, /meta: \(t, o, sha\) => `hub → \$\{o\}/);
  // The matrix's title is a title, and how to use it is a line below.
  assert.match(page, /checkH: "Checkpoints per PR", checkHint: "Click a box to open the walkthrough or the PR"/);
  assert.match(page, /\$\{band\("check", T\.checkH\)\}<p class="hint">\$\{T\.checkHint\}<\/p>/);
  // Roster, decisions and log: a fixed first column, the answer on a line of its own, the time apart from the event.
  for (const row of ['<li class="who">', '<li class="dec">', '<div class="ans">→ ', '<li class="logrow"><time>'])
    assert.ok(page.includes(row), row);
  assert.match(page, /li\.logrow \{ display: grid; grid-template-columns: 3\.4em minmax\(0, 1fr\);/);
  const stable = read("skills/hub/templates/dashboard.html");
  assert.doesNotMatch(stable, /checkHint|class="logrow"|class="who"/);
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

// A walkthrough page's PR request is the developer's approval (#209). Until the hub answers, the sync names the
// request in live.js, and the dashboard says that the approval was sent and the hub is handling it.
const walkItem = more => ({ id: "A4", title: "Title A4", status: "walk", phases: 4, base: "main", walkthrough: "A4-w1", reviewedDiff: "d1", ...more });
const walkState = item => ({ title: "Notify", owner: "Dev", lang: "en", autonomy: "low", workers: [], decisions: [], log: [],
  lanes: [{ name: "base", countsAsPr: true, items: [item] }] });

test("the preview sync lists an unanswered page request for a PR and drops it once the hub answers or the item moves on", t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vera-asked-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.copyFileSync(path.join(root, "canary/skills/hub/templates/sync.cjs"), path.join(dir, "sync.cjs"));
  const id = "0f8fad5b-d9cb-469f-a165-70867728950e", at = Date.parse("2026-11-13T11:50:00Z");
  const mail = (action, diff = "d1", level = "low") => {
    fs.mkdirSync(path.join(dir, "walk-feedback"), { recursive: true });
    fs.writeFileSync(path.join(dir, "walk-feedback", id + ".json"), JSON.stringify({ id, at, round: "A4-w1", head: "abc1234", level, action, diff, text: "t" }));
  };
  const asked = (item, qa = [], more = {}, head = "abc1234") => {
    fs.mkdirSync(path.join(dir, "walkthroughs"), { recursive: true });
    fs.writeFileSync(path.join(dir, "walkthroughs/A4-w1.js"), "window.HUB_WALK = " + JSON.stringify({ item: "A4", round: 1, head, qa }) + ";\n");
    fs.writeFileSync(path.join(dir, "state.js"), "window.HUB_STATE = " + JSON.stringify({ ...walkState(item), ...more }) + ";\n");
    execFileSync(process.execPath, ["sync.cjs", "--once"], { cwd: dir, stdio: "pipe", env: { ...process.env, PATH: path.dirname(process.execPath) } });
    return JSON.parse(fs.readFileSync(path.join(dir, "live.js"), "utf8").replace(/^window\.HUB_LIVE = /, "").replace(/;\s*$/, "")).walkAsked;
  };
  assert.deepEqual(asked(walkItem()), {}, "no request");
  mail("proceed");
  const listed = { A4: { round: "A4-w1" } };
  assert.deepEqual(asked(walkItem()), listed);
  assert.deepEqual(asked(walkItem(), [], { runtime: "claude-app" }), listed, "on the Claude app too");
  assert.deepEqual(asked(walkItem(), [{ q: "PR?", a: " ", feedbackId: id }]), listed, "an empty answer answers nothing");
  assert.deepEqual(asked(walkItem(), [{ q: "PR?", a: "Confirmed in chat.", feedbackId: id }]), {}, "the hub answered");
  assert.deepEqual(asked(walkItem({ status: "active" })), {}, "the item left the walkthrough");
  assert.deepEqual(asked(walkItem({ walkApproved: "A4-w1" })), {}, "approved");
  assert.deepEqual(asked(walkItem({ pr: 7 })), {}, "the PR is open");
  assert.deepEqual(asked(walkItem({ reviewPending: true })), {}, "the review comes first");
  assert.deepEqual(asked(walkItem(), [], { autonomy: "medium" }), {}, "the hub carries walkthroughs on");
  assert.deepEqual(asked(walkItem(), [], {}, "def5678"), {}, "the round was written again at another head");
  assert.deepEqual(asked(walkItem({ walkthrough: "A4-w2" })), {}, "a later round replaced it");
  assert.deepEqual(asked(walkItem({ reviewedDiff: "d2" })), {}, "the reviewed code changed");
  mail("proceed", "d1", "medium");
  assert.deepEqual(asked(walkItem()), {}, "only a request sent at low asks for the PR");
  mail("proceed", undefined);
  assert.deepEqual(asked(walkItem({ reviewedDiff: undefined })), {}, "no reviewed code to ask about");
  mail("ask");
  assert.deepEqual(asked(walkItem()), {}, "a question is the hub's to answer");
});

test("the preview dashboard says that an approval sent from the walkthrough page is with the hub", async () => {
  const vm = require("node:vm");
  const script = hub("templates/dashboard.html").match(/<script>([\s\S]*?)<\/script>/)[1];
  const draw = async (lang, item, live, autonomy = "low") => {
    const app = { innerHTML: "", querySelector: () => null, querySelectorAll: () => [] }, ctx = { console, queueMicrotask, setInterval() {}, addEventListener() {} };
    ctx.window = ctx;
    ctx.document = { title: "", documentElement: { style: {} }, querySelector: () => null, getElementById: () => app, createElement: () => ({ remove() {} }), addEventListener() {},
      head: { appendChild(el) {
        const file = el.src.split("?")[0], v = file === "state.js" ? { ...walkState(item), lang, autonomy } : file === "live.js" ? live : undefined;
        queueMicrotask(() => { if (v === undefined) return el.onerror(); ctx[file === "state.js" ? "HUB_STATE" : "HUB_LIVE"] = structuredClone(v); el.onload(); });
      } } };
    vm.createContext(ctx);
    vm.runInContext(script, ctx);
    for (let k = 0; k < 20; k++) await new Promise(r => setImmediate(r));
    return app.innerHTML;
  };
  const live = round => ({ at: new Date().toISOString(), workers: {}, prs: {}, walkAsked: { A4: { round } } });
  const said = [/<small>Approval sent<\/small>/, /<span class="st">Approval sent<\/span>/, /The hub is handling the approval sent from the walkthrough page\. If you did not send it, say so in the hub chat at once/];
  const plain = await draw("en", walkItem(), { at: new Date().toISOString(), workers: {}, prs: {} });
  assert.match(plain, /approve or ask in the hub chat/);
  for (const re of said) assert.doesNotMatch(plain, re);
  const asked = await draw("en", walkItem(), live("A4-w1"));
  for (const re of said) assert.match(asked, re);
  assert.doesNotMatch(asked, /approve or ask in the hub chat/);
  assert.doesNotMatch(asked, /[ᄀ-ᇿ㄰-㆏가-힯]/, "the English page has no Korean");
  assert.match(await draw("ko", walkItem(), live("A4-w1")), /<span class="st">승인 보냄<\/span>/);
  assert.match(await draw("en", walkItem({ id: "constructor", walkthrough: undefined }), { at: new Date().toISOString(), workers: {}, prs: {}, walkAsked: {} }), /approve or ask in the hub chat/);
  // The walkthrough page's own line for an approval it sent: the next step is the hub's.
  const page = hub("templates/walkthrough.html");
  assert.match(page, /\(m\.action === "proceed" && !m\.late \? t\.waitChat : t\.wait\)/);
  assert.match(page, /waitChat:"The hub is handling the approval"/);
  assert.match(page, /waitChat:"허브가 승인을 처리하는 중"/);
  for (const [why, item, l] of [["an older round", walkItem({ walkthrough: "A4-w2" }), live("A4-w1")], ["approved", walkItem({ status: "pr", walkApproved: "A4-w1" }), live("A4-w1")],
    ["the hub carries walkthroughs", walkItem(), live("A4-w1")]])
    for (const re of said) assert.doesNotMatch(await draw("en", item, l, why === "the hub carries walkthroughs" ? "medium" : "low"), re, why);
});
