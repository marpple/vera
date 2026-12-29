"use strict";
// A hub whose repo belongs to another gh account than the active one: `ghUser` in state.js names the login, and sync.cjs,
// mergecheck.cjs and preflight.cjs (--gh-user) ask GitHub as that account, with its token in the environment of their own
// gh calls and the merge preflight's `git fetch` only. `gh` is a script first on PATH with five accounts: dd, the active one, sees
// no repo; joy and joy_corp see joy/chalk; bot sees acme/app; corp is logged in to ghe.example.com. It logs every call's
// arguments, and who asked.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const vm = require("node:vm");
const { execFileSync, spawnSync } = require("node:child_process");
const { sleep, until, atEnd, SHOW, COLOURED } = require("./helpers.cjs");

const HUB = path.join(__dirname, "..", "skills", "hub");
const SYNC = path.join(HUB, "templates", "sync.cjs"), PREFLIGHT = path.join(HUB, "scripts", "preflight.cjs"), MERGECHECK = path.join(HUB, "scripts", "mergecheck.cjs"), DIFFHASH = path.join(HUB, "templates", "diffhash.cjs");
const TOKENS = ["GH_TOKEN", "GITHUB_TOKEN", "GH_ENTERPRISE_TOKEN", "GITHUB_ENTERPRISE_TOKEN"];
// The made-up tokens all hold this word: no file, argument, or line of output may.
const SECRET = "S3CRET", tokenOf = login => `gho_${login}${SECRET}`;
// A repo stands here as the hub writes it, with its host or without. joy_corp is an Enterprise Managed User's login, name_shortcode.
const SEES = { dd: [], joy: ["joy/chalk", "github.com/joy/chalk"], joy_corp: ["joy/chalk"], bot: ["acme/app"], corp: ["ghe.example.com/team/app", "team/app"] };
const HOSTS = { dd: "github.com", joy: "github.com", joy_corp: "github.com", bot: "github.com", corp: "ghe.example.com" };
const LIMIT = "HTTP 403: You have exceeded a secondary rate limit. (https://api.github.com/graphql)";

const GH = D => `#!/bin/sh
${SHOW}D="${D}"
echo "$*" >> "$D/argv"
set_tokens="$GH_TOKEN$GITHUB_TOKEN$GH_ENTERPRISE_TOKEN$GITHUB_ENTERPRISE_TOKEN"
if [ "$1 $2" = "auth token" ]; then
  # As the real gh: with a token variable set, that token is the answer for every account.
  [ -n "$set_tokens" ] && { echo "$set_tokens"; exit 0; }
  user=; host=github.com
  while [ $# -gt 0 ]; do case "$1" in --user) user=$2; shift;; --hostname) host=$2; shift;; esac; shift; done
  [ -f "$D/login/$host/$user" ] && { cat "$D/login/$host/$user"; exit 0; }
  echo "no oauth token found for $host account $user" >&2; exit 1
fi
tok="\${GH_TOKEN:-$GH_ENTERPRISE_TOKEN}"; var="\${GH_TOKEN:+GH_TOKEN}\${GH_ENTERPRISE_TOKEN:+GH_ENTERPRISE_TOKEN}"
if [ -n "$tok" ]; then who=$(cat "$D/owner/$tok" 2>/dev/null) || { echo "HTTP 401: Bad credentials (https://api.github.com/graphql)" >&2; exit 1; }; else who=$(cat "$D/active"); fi
[ "$1 $2" = "api user" ] && { echo "$who"; exit 0; }
repo=$(cat "$D/here"); n=$3; all="$*"
[ "$1 $2" = "repo view" ] && case "$3" in ""|--*) ;; *) repo=$3;; esac
while [ $# -gt 1 ]; do [ "$1" = --repo ] && repo=$2; shift; done
echo "$who \${var:-none} $repo" >> "$D/asked"
case "$all" in "pr view"*) [ -f "$D/limit" ] && { cat "$D/limit" >&2; exit 1; };; esac
grep -qx "$repo" "$D/sees/$who" || { echo "GraphQL: Could not resolve to a Repository with the name '$repo'. (repository)" >&2; exit 1; }
case "$all" in
  "pr view"*) show cat "$D/pr/$(echo "$repo" | tr / -)-$n.json" 2>/dev/null || { echo "HTTP 502" >&2; exit 1; };;
  "pr list"*) show echo "[]";;
  "repo view"*"--jq .url") echo "https://github.com/$repo";;
  "repo view"*) echo '{"nameWithOwner":"'"$repo"'","squashMergeAllowed":true,"mergeCommitAllowed":true,"rebaseMergeAllowed":false}';;
  *) exit 2;;
esac
`;

// A machine: the fake gh and its accounts, and an environment without this session's own tokens and gh host.
function lab(t) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "vera-gh-account-"))), bin = path.join(root, "bin"), D = path.join(root, "gh");
  // The folder goes only once each sync of it is gone: one that still writes live.js leaves a folder that is not empty.
  // So this step is given first and runs last, after the step each hub() gives for its own sync (#435).
  atEnd(t, () => fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  for (const d of [bin, path.join(D, "owner"), path.join(D, "sees"), path.join(D, "pr")]) fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(bin, "gh"), GH(D), { mode: 0o755 });
  fs.writeFileSync(path.join(bin, "orca"), "#!/bin/sh\necho '{}'\n", { mode: 0o755 });
  const login = (who, token = tokenOf(who)) => { const dir = path.join(D, "login", HOSTS[who]); fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, who), token + "\n"); fs.writeFileSync(path.join(D, "owner", token), who + "\n"); };
  for (const [who, repos] of Object.entries(SEES)) { login(who); fs.writeFileSync(path.join(D, "sees", who), repos.join("\n") + "\n"); }
  fs.writeFileSync(path.join(D, "active"), "dd\n");
  fs.writeFileSync(path.join(D, "here"), "joy/chalk\n");
  const pr = (repo, n, over = {}) => fs.writeFileSync(path.join(D, "pr", `${repo.replace(/\//g, "-")}-${n}.json`), JSON.stringify({ state: "OPEN", mergeStateStatus: "CLEAN", reviewDecision: "", headRefOid: "abc", statusCheckRollup: [], ...over }));
  const env = { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}`, VERA_CYCLE_MS: "100", VERA_UPDATE_CHECK: "0" };
  for (const k of [...TOKENS, "GH_HOST"]) delete env[k];
  const text = name => { try { return fs.readFileSync(path.join(D, name), "utf8"); } catch { return ""; } };
  return { root, bin, D, env, pr, login, argv: () => text("argv"), ssh: () => text("ssh"), git: () => text("git").split("\n").filter(Boolean), asked: () => text("asked").split("\n").filter(Boolean), forget: () => { fs.rmSync(path.join(D, "asked"), { force: true }); },
    expire: token => fs.rmSync(path.join(D, "owner", token)),
    // From now on every `pr view` fails with this line, whoever asks; with none, it answers again.
    limit: said => { const f = path.join(D, "limit"); if (!said) return fs.rmSync(f, { force: true }); fs.writeFileSync(f + ".tmp", said + "\n"); fs.renameSync(f + ".tmp", f); } };
}

const state = (repo, n, top = {}) => ({ v: 2, runtime: "orca", runId: "run_1", autonomy: "low", repo, lanes: [{ name: "Lane", countsAsPr: true, items: [{ id: "N1", title: "Item", status: "pr", phases: 5, base: "main", pr: n }] }], workers: [], decisions: [], needs: [], log: [], ...top });

// A hub folder of that machine, its sync started and stopped as the hub does it: `--start` leaves it detached.
function hub(t, m, name, s) {
  const dir = path.join(m.root, name), sync = path.join(dir, "sync.cjs");
  fs.mkdirSync(dir);
  fs.copyFileSync(SYNC, sync);
  const write = next => { fs.writeFileSync(path.join(dir, "state.js.tmp"), `window.HUB_STATE = ${JSON.stringify(next)};\n`); fs.renameSync(path.join(dir, "state.js.tmp"), path.join(dir, "state.js")); };
  write(s);
  const run = (arg, extra = {}) => execFileSync(process.execPath, [sync, arg], { env: { ...m.env, ...extra }, encoding: "utf8", timeout: 20000 });
  const live = () => { try { const ctx = { window: {} }; vm.runInNewContext(fs.readFileSync(path.join(dir, "live.js"), "utf8"), ctx); return JSON.parse(JSON.stringify(ctx.window.HUB_LIVE)); } catch { return null; } };
  const pid = () => { try { return Number(fs.readFileSync(path.join(dir, "sync.pid"), "utf8").trim()); } catch { return 0; } };
  const alive = p => { try { process.kill(p, 0); return true; } catch (e) { return e.code === "EPERM"; } };
  // A step of its own for each sync: one that throws keeps no other sync of the test alive, nor the folder.
  atEnd(t, async () => { const p = pid(); try { run("--stop"); } catch {} for (let k = 0; p && alive(p) && k < 100; k++) await sleep(50); });
  return { dir, write, live, pid, start: extra => run("--start", extra), once: extra => run("--once", extra), stop: () => run("--stop"), log: () => { try { return fs.readFileSync(path.join(dir, "sync.log"), "utf8"); } catch { return ""; } } };
}
const NO_ACCESS = "gh pr view 38 (N1): the active gh account cannot see joy/chalk: gh auth status lists the accounts; name one that can as ghUser in state.js";

test("the active account cannot see the repo: the line says how to see the accounts and where the hub names its own, and the last answer stays, marked", { timeout: 180000 }, async t => {
  const m = lab(t), h = hub(t, m, "hub", state("joy/chalk", 38, { ghUser: "joy" }));
  m.pr("joy/chalk", 38);
  h.start();
  const first = await until("the pull request as joy", () => { const l = h.live(); return l && l.prs && l.prs.N1 && l; }, 15000);
  assert.deepStrictEqual([first.prs.N1.state, first.prs.N1.merge, first.prs.N1.stale, first.errors], ["OPEN", "CLEAN", undefined, []]);
  // The hub takes the name away: gh asks as its active account again, which GitHub does not show this repo.
  h.write(state("joy/chalk", 38));
  const l = await until("the refusal", () => { const x = h.live(); return x && x.errors.length && x; }, 15000);
  assert.deepStrictEqual(l.errors, [NO_ACCESS]);
  assert.deepStrictEqual([l.prs.N1.state, l.prs.N1.stale], ["OPEN", true], "what gh said last, marked as old");
  assert.ok(m.asked().includes("dd none joy/chalk"), "asked as the active account, with no token");
});

test("the named account is used from the next cycle on, with no restart, and by a sync started again from another environment", { timeout: 240000 }, async t => {
  const m = lab(t), h = hub(t, m, "hub", state("joy/chalk", 38));
  m.pr("joy/chalk", 38);
  h.start();
  await until("the refusal", () => { const l = h.live(); return l && l.errors.includes(NO_ACCESS); }, 15000);
  const pid = h.pid();
  h.write(state("joy/chalk", 38, { ghUser: "joy" }));
  const l = await until("the pull request as joy", () => { const x = h.live(); return x && x.prs.N1 && !x.errors.length && x; }, 15000);
  assert.deepStrictEqual([l.prs.N1.state, l.prs.N1.stale, h.pid()], ["OPEN", undefined, pid], "the same sync: it read the name from state.js");
  // A restart from a session whose environment holds the token of the active account, then from one with none.
  for (const extra of [{ GH_TOKEN: tokenOf("dd") }, { GITHUB_TOKEN: tokenOf("dd"), GH_ENTERPRISE_TOKEN: tokenOf("dd") }, {}]) {
    h.stop();
    m.forget();
    h.start(extra);
    await until("a sync of its own", () => h.pid() && h.pid() !== pid, 15000);
    const again = await until("the pull request after the restart", () => { const x = h.live(); return x && m.asked().length && x.prs.N1 && !x.prs.N1.stale && !x.errors.length && x; }, 15000);
    assert.strictEqual(again.prs.N1.state, "OPEN", JSON.stringify(Object.keys(extra)));
    assert.deepStrictEqual([...new Set(m.asked())], ["joy GH_TOKEN joy/chalk"], "every question as joy, whatever the environment held");
  }
});

// #491: a hub that named no account ran on a token its start was given. A later resume started the sync without it, and
// nothing said so until an item had a pull request.
test("a start says at once when the account the sync asks as cannot see the hub's repo, and says nothing when it can or gh gave no answer", { timeout: 240000 }, async t => {
  const m = lab(t), h = hub(t, m, "hub", state("joy/chalk", 0));
  const WARN = 'warn: gh account: the active gh account cannot see joy/chalk: gh auth status lists the accounts; name one that can as ghUser in state.js (references/start.md, "Another gh account")';
  const lines = out => out.trim().split("\n");
  // No item has a pull request: the sync itself asks GitHub nothing, and live.js holds no error.
  let out = lines(h.start());
  assert.match(out[0], /^started sync \(pid \d+\)$/);
  assert.deepStrictEqual(out.slice(1), [WARN]);
  assert.deepStrictEqual(m.asked(), ["dd none joy/chalk"], "one question, as the active account");
  assert.deepStrictEqual(lines(h.start()), [`sync already running (pid ${h.pid()})`, WARN], "a start that finds one running asks too");
  // The start of a command that was given the token: the sync it leaves holds it, so nothing is wrong yet.
  h.stop();
  assert.deepStrictEqual(lines(h.start({ GH_TOKEN: tokenOf("joy") })).slice(1), []);
  // The next start, from a session that prefixes nothing, replaces that sync: the line is back.
  h.stop();
  assert.deepStrictEqual(lines(h.start()).slice(1), [WARN]);
  // The login in state.js: every start is quiet, whatever its environment holds.
  h.write(state("joy/chalk", 0, { ghUser: "joy" }));
  for (const extra of [{}, { GH_TOKEN: tokenOf("dd") }]) { h.stop(); assert.deepStrictEqual(lines(h.start(extra)).slice(1), [], JSON.stringify(Object.keys(extra))); }
  // A named account that cannot see it, and one that is not logged in.
  h.write(state("joy/chalk", 0, { ghUser: "bot" }));
  assert.deepStrictEqual(lines(h.start()).slice(1), ['warn: gh account: the gh account bot (ghUser in state.js) cannot see joy/chalk: check it with gh auth status, or name another (references/start.md, "Another gh account")']);
  h.write(state("joy/chalk", 0, { ghUser: "ghost" }));
  assert.match(lines(h.start())[1], /^warn: gh account: the gh account ghost \(ghUser in state\.js\) is not logged in on github\.com: /);
  // An answer gh could not get is no word about the account, and a hub with no repo in state.js is asked nothing.
  h.write(state("joy/chalk", 0));
  fs.writeFileSync(path.join(m.D, "sees", "dd"), "joy/chalk\n");
  assert.deepStrictEqual(lines(h.start()).slice(1), []);
  fs.writeFileSync(path.join(m.D, "sees", "dd"), "\n");
  m.forget();
  h.write(state("", 0));
  assert.deepStrictEqual(lines(h.start()).slice(1), []);
  assert.deepStrictEqual(m.asked(), []);
  assert.ok(!m.argv().includes(SECRET) && !/auth (switch|login|logout)/.test(m.argv()));
});

test("a named account that cannot see the repo, one that is not logged in, and a name that is no login: each has its line", { timeout: 240000 }, async t => {
  const m = lab(t), h = hub(t, m, "hub", state("joy/chalk", 38, { ghUser: "bot" }));
  m.pr("joy/chalk", 38);
  h.start();
  const line = async (what, ghUser) => { if (ghUser !== undefined) h.write(state("joy/chalk", 38, { ghUser })); return (await until(what, () => { const l = h.live(); return l && l.errors.length && (!what.test || what.test(l.errors[0])) && l; }, 15000)).errors; };
  assert.deepStrictEqual(await line(/bot/), ["gh pr view 38 (N1): the gh account bot (ghUser in state.js) cannot see joy/chalk: check it with gh auth status, or name another"]);
  assert.deepStrictEqual(await line(/ghost/, "ghost"), ["gh pr view 38 (N1): the gh account ghost (ghUser in state.js) is not logged in on github.com: gh auth login, or name one that gh auth status lists"]);
  const clean = async () => { h.write(state("joy/chalk", 38, { ghUser: "joy" })); await until("the pull request as joy", () => { const l = h.live(); return l && l.prs.N1 && !l.errors.length; }, 15000); };
  for (const bad of ["--web", "joy smith", "joy;id", "-joy", "_joy", "joy/chalk", 42, ["joy"], "j".repeat(40)]) {
    // A cycle with no error first, so that the line below is the work of this value and not left by the one before.
    await clean();
    const before = m.argv();
    assert.deepStrictEqual(await line(/not a GitHub login/, bad), ["gh pr view 38 (N1): ghUser in state.js is not a GitHub login: name an account that gh auth status lists"], JSON.stringify(bad));
    // The cycle that printed the line asked gh nothing: the name never became an argument. A last cycle as joy may stand before it.
    const since = m.argv().slice(before.length).split("\n").filter(a => a && !a.startsWith("pr view 38 --repo joy/chalk "));
    assert.ok(!since.some(a => a.includes(String(bad))), `${JSON.stringify(bad)}: ${since.join(" | ")}`);
  }
  await clean();
});

test("the sync reads what gh answers the named account also when a variable makes gh colour it", { timeout: 180000 }, t => {
  const m = lab(t), h = hub(t, m, "hub", state("joy/chalk", 38, { ghUser: "joy" }));
  m.pr("joy/chalk", 38);
  for (const extra of COLOURED) {
    h.once(extra);
    const l = h.live();
    assert.deepStrictEqual([l.errors, l.prs.N1 && l.prs.N1.state], [[], "OPEN"], Object.keys(extra)[0]);
  }
  assert.deepStrictEqual([...new Set(m.asked())], ["joy GH_TOKEN joy/chalk"]);
});

test("the login of an Enterprise Managed User, with its underscore, is a login", { timeout: 180000 }, async t => {
  const m = lab(t), h = hub(t, m, "hub", state("joy/chalk", 38, { ghUser: "joy_corp" }));
  m.pr("joy/chalk", 38);
  h.start();
  const l = await until("an answer or an error", () => { const x = h.live(); return x && (x.errors.length || x.prs.N1) && x; }, 15000);
  assert.deepStrictEqual([l.errors, l.prs.N1 && l.prs.N1.state], [[], "OPEN"]);
  assert.deepStrictEqual([...new Set(m.asked())], ["joy_corp GH_TOKEN joy/chalk"]);
});

test("a rate limit, which GitHub answers with 403 too, is not taken for a missing access: gh's own words stand", { timeout: 180000 }, async t => {
  const m = lab(t), hubs = [hub(t, m, "hub-a", state("joy/chalk", 38)), hub(t, m, "hub-b", state("joy/chalk", 38, { ghUser: "joy" }))];
  m.pr("joy/chalk", 38);
  m.limit(LIMIT);
  for (const h of hubs) h.start();
  let before = "";
  for (const said of [LIMIT, "HTTP 403: API Rate Limit Exceeded (https://api.github.com/graphql)"]) {
    m.limit(said);
    for (const [i, h] of hubs.entries()) {
      const { errors } = await until("a line of its own", () => { const x = h.live(); return x && x.errors.length && x.errors[0] !== before && x; }, 15000);
      assert.deepStrictEqual(errors, [`gh pr view 38 (N1): ${said}`], i ? "as joy" : "as the active account");
    }
    before = `gh pr view 38 (N1): ${said}`;
  }
  assert.deepStrictEqual([...new Set(m.asked())].sort(), ["dd none joy/chalk", "joy GH_TOKEN joy/chalk"]);
});

test("two hubs at once, each with its account: neither sees the other's repo, nothing switches the active account, and no token is written", { timeout: 180000 }, async t => {
  const m = lab(t), a = hub(t, m, "hub-a", state("joy/chalk", 38, { ghUser: "joy" })), b = hub(t, m, "hub-b", state("acme/app", 7, { ghUser: "bot" })), c = hub(t, m, "hub-c", state("acme/app", 7));
  m.pr("joy/chalk", 38, { headRefOid: "aaa" });
  m.pr("acme/app", 7, { headRefOid: "bbb" });
  for (const h of [a, b, c]) h.start();
  const heads = await until("both pull requests", () => { const [x, y, z] = [a, b, c].map(h => h.live()); return x && y && z && x.prs.N1 && y.prs.N1 && z.errors.length && [x, y, z]; }, 15000);
  assert.deepStrictEqual(heads.slice(0, 2).map(l => [l.prs.N1.head, l.errors]), [["aaa", []], ["bbb", []]]);
  assert.match(heads[2].errors[0], /the active gh account cannot see acme\/app/, "a hub that names none still asks as the active account");
  assert.deepStrictEqual([...new Set(m.asked())].sort(), ["bot GH_TOKEN acme/app", "dd none acme/app", "joy GH_TOKEN joy/chalk"]);
  assert.doesNotMatch(m.argv(), /auth (switch|login|logout|status)/);
  assert.strictEqual(fs.readFileSync(path.join(m.D, "active"), "utf8"), "dd\n");
  // The token is in the environment of the gh call, and nowhere a file or a process list shows.
  const ps = [a, b, c].map(h => execFileSync("ps", ["-p", String(h.pid()), "-o", "command="], { encoding: "utf8" })).join("\n");
  const files = [a, b, c].flatMap(h => fs.readdirSync(h.dir).filter(n => n !== "sync.cjs").map(n => { try { return fs.readFileSync(path.join(h.dir, n), "utf8"); } catch { return ""; } }));
  for (const [what, text] of [["gh's arguments", m.argv()], ["the sync's command line", ps], ["a hub folder", files.join("\n")], ["sync.log", [a, b, c].map(h => h.log()).join("\n")]]) assert.ok(!text.includes(SECRET), what);
  assert.match(m.argv(), /^auth token --hostname github\.com --user joy$/m);
});

test("a repo on another host takes that host's login, in the variable gh reads for it", { timeout: 180000 }, async t => {
  const m = lab(t), h = hub(t, m, "hub", state("ghe.example.com/team/app", 3, { ghUser: "corp" }));
  m.pr("ghe.example.com/team/app", 3);
  h.start({ GH_TOKEN: tokenOf("dd") });
  const l = await until("the pull request", () => { const x = h.live(); return x && x.prs.N1 && x; }, 15000);
  assert.deepStrictEqual([l.prs.N1.state, l.errors], ["OPEN", []]);
  assert.deepStrictEqual([...new Set(m.asked())], ["corp GH_ENTERPRISE_TOKEN ghe.example.com/team/app"]);
  assert.match(m.argv(), /^auth token --hostname ghe\.example\.com --user corp$/m);
});

test("a repo written without a host is on GH_HOST, where gh asks for it, and a host written in the repo wins over GH_HOST", { timeout: 180000 }, async t => {
  const m = lab(t), h = hub(t, m, "hub", state("team/app", 3, { ghUser: "corp" }));
  m.pr("team/app", 3, { headRefOid: "ghe" });
  m.pr("github.com/joy/chalk", 38, { headRefOid: "dotcom" });
  h.start({ GH_HOST: "ghe.example.com" });
  const l = await until("an answer or an error", () => { const x = h.live(); return x && (x.errors.length || x.prs.N1) && x; }, 15000);
  assert.deepStrictEqual([l.errors, l.prs.N1 && l.prs.N1.head], [[], "ghe"]);
  assert.deepStrictEqual([...new Set(m.asked())], ["corp GH_ENTERPRISE_TOKEN team/app"]);
  const tokens = () => m.argv().split("\n").filter(a => a.startsWith("auth token"));
  // Two lookups: the start asks once whether the account sees the repo, in its own process, and the sync asks in its own.
  assert.deepStrictEqual(tokens(), ["auth token --hostname ghe.example.com --user corp", "auth token --hostname ghe.example.com --user corp"]);
  // The same sync, with GH_HOST still in its environment.
  h.write(state("github.com/joy/chalk", 38, { ghUser: "joy" }));
  const next = await until("the other repo's answer or an error", () => { const x = h.live(); return x && (x.errors.length || (x.prs.N1 && x.prs.N1.head === "dotcom")) && x; }, 15000);
  assert.deepStrictEqual(next.errors, []);
  assert.ok(m.asked().includes("joy GH_TOKEN github.com/joy/chalk"), m.asked().join(" | "));
  assert.deepStrictEqual(tokens().slice(2), ["auth token --hostname github.com --user joy"]);
});

test("a token GitHub stopped taking is asked for again at once, not after its five minutes", { timeout: 180000 }, async t => {
  const m = lab(t), h = hub(t, m, "hub", state("joy/chalk", 38, { ghUser: "joy" }));
  m.pr("joy/chalk", 38, { headRefOid: "one" });
  h.start();
  await until("the first answer", () => { const l = h.live(); return l && l.prs.N1 && l.prs.N1.head === "one"; }, 15000);
  // gh renewed joy's token: the one the sync holds is refused from now on.
  m.login("joy", `gho_joyNEW${SECRET}`);
  m.expire(tokenOf("joy"));
  m.pr("joy/chalk", 38, { headRefOid: "two" });
  const l = await until("the answer with the new token", () => { const x = h.live(); return x && x.prs.N1 && x.prs.N1.head === "two" && x; }, 15000);
  assert.deepStrictEqual([l.prs.N1.stale, l.errors], [undefined, []]);
  assert.strictEqual(m.argv().split("\n").filter(a => a.startsWith("auth token")).length, 3, "one lookup by the start's own question, one by the sync at its start, one after the refusal");
});

// preflight.cjs with the stubs it needs: a git whose origin is the repo, an orca, and an ssh that logs what it is asked and knows
// one alias, github.com-work: the test never reads the ssh config of the machine it runs on.
function preflight(m, args = [], extra = {}, remote = "git@github.com:joy/chalk.git") {
  fs.writeFileSync(path.join(m.bin, "git"), '#!/bin/sh\ncase "$1 $2" in "remote get-url") echo "${REMOTE}";; *) echo "git version 2.40.0";; esac\n'.replace("${REMOTE}", remote), { mode: 0o755 });
  fs.writeFileSync(path.join(m.bin, "ssh"), `#!/bin/sh\necho "$*" >> "${m.D}/ssh"\n[ "$1" = -G ] || exit 2\necho "user git"\ncase "$2" in github.com-work) echo "hostname github.com";; *) echo "hostname $2";; esac\necho "port 22"\n`, { mode: 0o755 });
  fs.writeFileSync(path.join(m.bin, "orca"), '#!/bin/sh\ncase "$1 $2" in "--version ") echo "1.4.256";; "repo list") echo "[]";; "skills get") echo "# orchestration";; *) exit 2;; esac\n', { mode: 0o755 });
  const env = { PATH: `${m.bin}:/usr/bin:/bin`, ...extra };
  const r = spawnSync(process.execPath, [PREFLIGHT, ...args], { env, encoding: "utf8", timeout: 30000 });
  return { code: r.status, lines: r.stdout.trim().split("\n").filter(Boolean), all: r.stdout + r.stderr };
}

test("the preflight says how to see the accounts, and checks as the one it is given, without a switch", { timeout: 180000 }, t => {
  const m = lab(t);
  const OTHER = "see your accounts with: gh auth status; when another one has access, run this again with --gh-user <login>, and write that login as ghUser in the state.js of a hub that already runs (references/start.md, \"Another gh account\"): the hub uses that account without switching gh";
  const said = "GraphQL: Could not resolve to a Repository with the name 'joy/chalk'. (repository)";
  assert.deepStrictEqual(preflight(m), { code: 1, lines: [`missing: the gh account has no access to this repo (${said}) — give it access, or ${OTHER}; or log in to an account that has it: gh auth login`], all: preflight(m).all });
  for (const args of [["--gh-user", "joy"], ["--gh-user=joy"], ["--runtime", "orca", "--gh-user", "joy"], ["--gh-user", "joy", "--runtime=orca"]]) {
    const r = preflight(m, args);
    assert.deepStrictEqual([r.code, r.lines.length], [0, 1], `${args.join(" ")}: ${r.lines.join(" | ")}`);
    assert.match(r.lines[0], /^ok: orca 1\.4\.256, gh joy, node /, args.join(" "));
  }
  assert.match(preflight(m, ["--gh-user", "joy_corp"]).lines[0], /^ok: orca 1\.4\.256, gh joy_corp, node /, "an Enterprise Managed User's login");
  // A session whose environment holds the active account's token: the named account still answers.
  assert.match(preflight(m, ["--gh-user", "joy"], { GH_TOKEN: tokenOf("dd"), GITHUB_TOKEN: tokenOf("dd") }).lines[0], /^ok: orca 1\.4\.256, gh joy, /);
  assert.deepStrictEqual(preflight(m, ["--gh-user", "bot"]).lines, [`missing: the gh account bot has no access to this repo (${said}) — give it access, or ${OTHER}`]);
  assert.deepStrictEqual(preflight(m, ["--gh-user", "ghost"]).lines, ["missing: the gh account ghost is not logged in on github.com — run: gh auth login --hostname github.com, or name an account that gh auth status lists"]);
  for (const bad of [["--gh-user"], ["--gh-user", "--web"], ["--gh-user=joy smith"], ["--gh-user", "joy", "extra"], ["--gh-user=-j"], ["--gh-user=_j"]])
    assert.deepStrictEqual(preflight(m, bad).lines, ["missing: usage: node preflight.cjs [--runtime orca|claude-app] [--gh-user <login>]"], bad.join(" "));
  assert.doesNotMatch(m.argv(), /auth (switch|login|logout)/);
  assert.ok(!preflight(m, ["--gh-user", "joy"]).all.includes(SECRET) && !m.argv().includes(SECRET));
  assert.strictEqual(fs.readFileSync(path.join(m.D, "active"), "utf8"), "dd\n");
});

test("the preflight asks for the token of the host behind an ssh remote: an alias of ssh's config, or GitHub's ssh host for port 443", { timeout: 180000 }, t => {
  for (const [remote, ssh] of [["git@github.com-work:joy/chalk.git", "-G github.com-work\n"], ["ssh://git@ssh.github.com:443/joy/chalk.git", "-G ssh.github.com\n"], ["https://github.com/joy/chalk.git", ""]]) {
    const m = lab(t), r = preflight(m, ["--gh-user", "joy"], {}, remote);
    assert.deepStrictEqual([r.code, r.lines.length], [0, 1], `${remote}: ${r.lines.join(" | ")}`);
    assert.match(r.lines[0], /^ok: orca 1\.4\.256, gh joy, node /, remote);
    assert.deepStrictEqual(m.argv().split("\n").filter(a => a.startsWith("auth token")), ["auth token --hostname github.com --user joy"], remote);
    assert.strictEqual(m.ssh(), ssh, `${remote}: ssh is asked for the host of an ssh remote only`);
  }
});

test("the merge preflight asks as the hub's account, its git fetch too and no other git call, and says where the account is named when the one in use cannot see the repo", { timeout: 180000 }, t => {
  const m = lab(t), origin = path.join(m.root, "origin"), wt = path.join(m.root, "wt"), dir = path.join(m.root, "hub");
  const env = { ...m.env, GIT_CONFIG_GLOBAL: os.devNull, GIT_CONFIG_NOSYSTEM: "1", GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.com" };
  const git = (cwd, ...a) => execFileSync("git", a, { cwd, env, encoding: "utf8" }).trim();
  const commit = (cwd, text) => { fs.writeFileSync(path.join(cwd, "app.js"), text); git(cwd, "add", "-A"); git(cwd, "commit", "-qm", "app"); };
  for (const d of [origin, dir]) fs.mkdirSync(d);
  git(origin, "init", "-q", "-b", "main");
  commit(origin, "const a = 1;\n");
  git(m.root, "clone", "-q", origin, wt);
  git(wt, "checkout", "-qb", "feature");
  commit(wt, "const a = 2;\n");
  git(wt, "push", "-q", "origin", "feature");
  const head = git(wt, "rev-parse", "origin/feature"), reviewed = execFileSync(process.execPath, [DIFFHASH, wt, "origin/main", "origin/feature"], { env, encoding: "utf8" }).trim();
  m.pr("joy/chalk", 41, { baseRefName: "main", headRefName: "feature", headRefOid: head, statusCheckRollup: [{ __typename: "CheckRun", name: "test", status: "COMPLETED", conclusion: "SUCCESS" }] });
  const check = (top, extra = {}) => {
    fs.writeFileSync(path.join(dir, "state.js"), `window.HUB_STATE = ${JSON.stringify({ v: 2, hashForm: 2, repo: "joy/chalk", autonomy: "low", ...top, lanes: [{ items: [{ id: "N1", status: "ready", base: "main", branch: "feature", pr: 41, reviewedDiff: reviewed, mergeApproved: reviewed, walkDiff: reviewed, walkthrough: "N1-w1", walkApproved: "N1-w1" }] }] })};\n`);
    const r = spawnSync(process.execPath, [MERGECHECK, dir, "N1", wt], { env: { ...env, ...extra }, encoding: "utf8", timeout: 40000 });
    assert.ok(!(r.stdout + r.stderr).includes(SECRET), "no token in what it prints");
    return [r.status, r.stdout.split("\n")[0]];
  };
  const ok = new RegExp(`^ok: N1 \\(#41\\) at ${head}: `);
  for (const [ghUser, extra] of [["joy", {}], ["joy", { GH_TOKEN: tokenOf("dd") }], ["joy_corp", {}], ...COLOURED.map(extra => ["joy", extra])]) { const [code, line] = check({ ghUser }, extra); assert.strictEqual(code, 0, line); assert.match(line, ok); }
  // A git first on PATH that logs each subcommand and whether a token variable is set, never the token, and then runs the real
  // one: over HTTPS the fetch asks GitHub, so it has the account's token, and no other git call has, in this script or its children.
  const real = execFileSync("sh", ["-c", "command -v git"], { env, encoding: "utf8" }).trim();
  fs.writeFileSync(path.join(m.bin, "git"), `#!/bin/sh
sub=; skip=
for a in "$@"; do if [ -n "$skip" ]; then skip=; else case "$a" in -c|-C) skip=1;; -*) ;; *) sub=$a; break;; esac; fi; done
if [ -n "$GH_TOKEN$GITHUB_TOKEN$GH_ENTERPRISE_TOKEN$GITHUB_ENTERPRISE_TOKEN" ]; then echo "$sub token"; else echo "$sub none"; fi >> "${m.D}/git"
exec "${real}" "$@"
`, { mode: 0o755 });
  for (const [autonomy, code] of [["low", 0], ["very-low", 1]]) {
    const at = m.git().length, r = check({ ghUser: "joy", autonomy }), calls = m.git().slice(at);
    assert.strictEqual(r[0], code, r[1]);
    assert.deepStrictEqual(calls.filter(c => !c.endsWith(" none")), ["fetch token"], `${autonomy}: ${calls.join(" | ")}`);
    for (const sub of ["rev-parse", "merge-tree"]) assert.ok(calls.includes(`${sub} none`), `${autonomy}, ${sub}: ${calls.join(" | ")}`);
  }
  assert.deepStrictEqual(check({}), [2, "cannot check: gh pr view 41 failed: GraphQL: Could not resolve to a Repository with the name 'joy/chalk'. (repository) (the gh account in use cannot see the repo: gh auth status lists the accounts, and ghUser in state.js names the one this hub uses)"]);
  assert.deepStrictEqual(check({ ghUser: "ghost" }), [2, "cannot check: the gh account ghost (ghUser in state.js) is not logged in on github.com: gh auth login, or name one that gh auth status lists"]);
  assert.deepStrictEqual(check({ ghUser: "--web" }), [2, "cannot check: ghUser in state.js is not a GitHub login: name an account that gh auth status lists"]);
  assert.deepStrictEqual(check({ ghUser: "joy" }, { GH_HOST: "ghe.example.com" }), [2, "cannot check: the gh account joy (ghUser in state.js) is not logged in on ghe.example.com: gh auth login, or name one that gh auth status lists"], "a repo written without a host is on GH_HOST");
  m.limit(LIMIT);
  for (const top of [{}, { ghUser: "joy" }]) assert.deepStrictEqual(check(top), [2, `cannot check: gh pr view 41 failed: ${LIMIT}`], "a rate limit is no missing access");
  assert.doesNotMatch(m.argv(), /auth (switch|login|logout)|--web/);
  assert.ok(!m.argv().includes(SECRET));
});

test("the hub is told to choose an account, never to switch, and where the name goes", () => {
  const start = fs.readFileSync(path.join(HUB, "references", "start.md"), "utf8"), at = start.indexOf("\n## Another gh account\n"), part = start.slice(at, start.indexOf("\n## ", at + 5));
  assert.ok(at > 0, "a section of its own in start.md");
  for (const text of ["Never run `gh auth switch`", "do not take the repo's owner for an account", "`--gh-user <login>`", "Write the login as `ghUser` in `state.js`, the login and never a token", "without a restart", "`GH_TOKEN=\"$(gh auth token --user <ghUser>)\"`", "`checkswait.cjs` included", "a `git push` or `git fetch` over HTTPS that takes its password from `gh` needs the same prefix", "`## Environment` part of each item's spec", "**On a resume**", "`sync.cjs --start` prints `warn: gh account:`", "**A hub that runs and names none.**", "record the login in `state.js` then, before you go on", "a note in `spec.md` does not carry the account"]) assert.ok(part.includes(text), text);
  assert.match(fs.readFileSync(path.join(HUB, "templates", "state.js"), "utf8"), /\/\/ ghUser: only when the repo belongs to another account than gh's active one: that account's login, never a token\./);
});
