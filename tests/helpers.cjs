"use strict";
// What the tests that run another process share. Not a test: `node --test` runs only the *.test.cjs files of this folder.
// A test that must see another process reach a state waits for that state with until, never for a fixed time: a slow
// machine then makes the test slower, not red.
const sleep = ms => new Promise(r => setTimeout(r, ms));

// fetch for a page under test: the reply it gives has its body already. A page reads the body after the headers (r.json()), and a
// test that counts its requests to know when the page is calm saw none in between: with a body that took 60 ms the test went on while
// the page still waited, and found the page as it was before the reply.
async function wholeFetch(...args) {
  const r = await fetch(...args), body = await r.arrayBuffer();
  return new Response([204, 205, 304].includes(r.status) ? null : body, { status: r.status, statusText: r.statusText, headers: r.headers });
}

// Waits until fn() gives a truthy value and returns that value; after ms, throws an error that names what it waited for.
// 30 s by default. It returns as soon as fn() holds, so the bound costs a passing test nothing: it is how long a test
// that fails takes to say so. 8 s was too short beside other test runs: at a load average of 76, 20 waits of one full
// run ended at it, in tests whose scripts were right. A test that bounds itself does so with a longer time than this.
async function until(what, fn, ms = 30000) {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error(`timed out after ${ms} ms waiting for ${what}`);
    await sleep(25);
  }
}

// A test's cleanup: atEnd(t, fn) runs fn after the test, the one given last first, and every one of them although one
// before it threw; the test then fails with the first error. t.after alone runs a test's hooks in the order given and
// stops at the first that throws. So a folder that was removed before the process that writes into it was ended, or one
// removal that failed, left the processes of the hooks behind it alive, and a file with a live process does not end (#428).
// A test that starts a process ends it with this, not with t.after. A step given once the steps have run would never run:
// it throws, so a part of a test that went on after the test failed starts nothing that stays.
const ENDS = new WeakMap();
function atEnd(t, fn) {
  if (!ENDS.has(t)) {
    const steps = { fns: [], over: false };
    ENDS.set(t, steps);
    t.after(async () => {
      let failed = false, first;
      while (steps.fns.length) try { await steps.fns.pop()(); } catch (e) { if (!failed) [failed, first] = [true, e]; }
      steps.over = true;
      if (failed) throw first;
    });
  }
  const steps = ENDS.get(t);
  if (steps.over) throw new Error("atEnd: the test's cleanup already ran, so this step would never run");
  steps.fns.push(fn);
}

// What a page that shows the state.js of this folder as it is now sends with an answer: a hash of what the to-do says (sync.cjs, shownHash).
function shownNow(dir, { kind, ref, plan }) {
  const ctx = { window: {} };
  require("node:vm").runInNewContext(require("node:fs").readFileSync(require("node:path").join(dir, "state.js"), "utf8"), ctx);
  const { decisions = [], lanes = [] } = ctx.window.HUB_STATE, d = decisions.find(x => x.id === ref || x.text === ref), i = lanes.flatMap(l => l.items).find(x => x.id === ref);
  const says = kind === "decision" ? d && [d.text, d.options || null, d.recommend || null, plan || null] : kind === "merge" ? i && [i.head, i.pr, i.walkthrough, i.ext || null] : i && [i.ext || null];
  return says && JSON.stringify(says).split("").reduce((h, c) => (h * 31 + c.charCodeAt()) >>> 0, 0).toString(16);
}

// A fake review page polls for the decision and parses it immediately. Never expose a partial file.
function publishDecision(file, decision) {
  const fs = require("node:fs");
  fs.writeFileSync(file + ".tmp", JSON.stringify(decision));
  fs.renameSync(file + ".tmp", file);
}

// The fake plannotator of specreview.test.cjs and approval.test.cjs. The first of them says what it does.
const FAKE_PLANNOTATOR = `#!/usr/bin/env node
"use strict";
const fs = require("fs"), http = require("http"), path = require("path");
const args = process.argv.slice(2);
const mode = process.env.FAKE_PN_MODE || "serve";
const rf = args[args.indexOf("--result-file") + 1];
fs.appendFileSync(process.env.FAKE_PN_RECORD, JSON.stringify({ args, browser: process.env.PLANNOTATOR_BROWSER, ready: process.env.PLANNOTATOR_READY_FILE, cwd: process.cwd(), pid: process.pid, at: Date.now(), words: __dirname }) + "\\n");
process.on("SIGTERM", () => { fs.appendFileSync(process.env.FAKE_PN_RECORD, JSON.stringify({ sigterm: process.pid }) + "\\n"); process.exit(143); });
if (mode === "fail") { console.error("File not found: spec.md"); process.exit(2); }
setTimeout(() => process.exit(0), 300000); // a run cut short, with no test.after, leaves no fake behind for long
setInterval(() => { if (!fs.existsSync(path.dirname(rf))) process.exit(0); }, 30); // its test is over; "silent" waits here
if (mode !== "silent") {
  if (fs.existsSync(rf)) { console.error("Result file already exists: " + rf); process.exit(2); }
  let settled = null;
  const settle = d => {
    if (settled) return;
    settled = d;
    console.log(JSON.stringify(d));
    setTimeout(() => { fs.writeFileSync(rf, JSON.stringify(d)); process.exit(0); }, Number(process.env.FAKE_PN_DELAY || 300));
  };
  const srv = http.createServer((req, res) => {
    if (req.method === "POST" && req.url === "/api/exit" && mode !== "deaf") { res.end('{"ok":true}'); settle({ decision: "dismissed" }); }
    else if (req.method === "GET" && req.url === "/api/plan") res.end(JSON.stringify({ plan: "", mode: "annotate", filePath: args[1] }));
    else { res.statusCode = 404; res.end(); }
  });
  srv.listen(0, "127.0.0.1", () => {
    const url = "http://localhost:" + srv.address().port;
    if (process.env.PLANNOTATOR_READY_FILE && !process.env.FAKE_PN_NOREADY) fs.appendFileSync(process.env.PLANNOTATOR_READY_FILE, JSON.stringify({ url, isRemote: false, port: srv.address().port }) + "\\n");
    console.error("Resolved: spec.md\\n\\n  Plannotator session ready: " + url); // the address of the ready file, as Plannotator prints it (#968)
  });
  const decide = path.join(path.dirname(rf), "decide.json");
  setInterval(() => {
    if (!fs.existsSync(decide)) return;
    const d = JSON.parse(fs.readFileSync(decide, "utf8"));
    fs.unlinkSync(decide);
    settle(d);
  }, 30);
}
`;

// The checks of one commit as `gh pr view --json statusCheckRollup` gives them: every run of a check, also one that a newer run replaced.
const T1 = "2026-12-21T06:54:18Z", T2 = "2026-12-21T06:59:33Z", T3 = "2026-12-21T07:14:02Z", NONE = "0001-01-01T00:00:00Z"; // gh's time for a run that never started
const checkRun = (workflowName, name, conclusion, startedAt, more) => ({ __typename: "CheckRun", workflowName, name, status: "COMPLETED", conclusion, startedAt, completedAt: startedAt, ...more });
const openRun = (workflowName, name, status, startedAt) => checkRun(workflowName, name, "", startedAt, { status, completedAt: NONE });
// A job "ci / test" of a workflow run, both named in its link: one that still runs has no conclusion.
const jobOf = (link, conclusion, startedAt) => ({ ...(conclusion ? checkRun("ci", "test", conclusion, startedAt) : openRun("ci", "test", "IN_PROGRESS", startedAt)), detailsUrl: `https://github.com/acme/app/actions/runs/${link}` });
// Each case with the names of the checks that count as passed, failed, and not finished.
const ROLLUPS = {
  "failed, then passed": { rollup: [checkRun("sandbox", "sandbox", "FAILURE", T1), checkRun("ci", "test (18)", "SUCCESS", T1), checkRun("sandbox", "sandbox", "SUCCESS", T2)], pass: ["ci / test (18)", "sandbox / sandbox"] },
  "cancelled, then passed": { rollup: [checkRun("ci", "lint", "CANCELLED", T1), checkRun("ci", "lint", "SUCCESS", T2)], pass: ["ci / lint"] },
  "cancelled before it started, then passed": { rollup: [checkRun("ci", "lint", "CANCELLED", NONE, { completedAt: T1 }), checkRun("ci", "lint", "SUCCESS", T2)], pass: ["ci / lint"] },
  "passed, then failed": { rollup: [checkRun("ci", "lint", "SUCCESS", T1), checkRun("ci", "lint", "FAILURE", T2)], fail: ["ci / lint"] },
  "passed, then cancelled": { rollup: [checkRun("ci", "lint", "SUCCESS", T1), checkRun("ci", "lint", "CANCELLED", T2)], fail: ["ci / lint"] },
  "failed, then running": { rollup: [checkRun("ci", "lint", "FAILURE", T1), openRun("ci", "lint", "IN_PROGRESS", T2)], open: ["ci / lint"] },
  "passed, then queued with no start time": { rollup: [checkRun("ci", "lint", "SUCCESS", T2), openRun("ci", "lint", "QUEUED", NONE)], open: ["ci / lint"] },
  "two checks": { rollup: [checkRun("ci", "test (18)", "FAILURE", T1), checkRun("ci", "test (26)", "SUCCESS", T2)], pass: ["ci / test (26)"], fail: ["ci / test (18)"] },
  "two workflows with a job of one name": { rollup: [checkRun("release", "build", "FAILURE", T1), checkRun("ci", "build", "SUCCESS", T2)], pass: ["ci / build"], fail: ["release / build"] },
  // A push run and a pull_request run of one workflow often start in the same second, and the rollup does not name the event.
  "passed and failed, started together": { rollup: [checkRun("ci", "lint", "FAILURE", T1), checkRun("ci", "lint", "SUCCESS", T1)], pass: ["ci / lint"], fail: ["ci / lint"] },
  "cancelled and running, started together": { rollup: [checkRun("ci", "lint", "CANCELLED", T1), openRun("ci", "lint", "IN_PROGRESS", T1)], fail: ["ci / lint"], open: ["ci / lint"] },
  "passed and running, started together": { rollup: [openRun("ci", "lint", "IN_PROGRESS", T1), checkRun("ci", "lint", "SUCCESS", T1)], pass: ["ci / lint"], open: ["ci / lint"] },
  "two jobs of one run, one failed": { rollup: [jobOf("111/job/1", "FAILURE", T1), jobOf("111/job/2", "SUCCESS", T2)], pass: ["ci / test"], fail: ["ci / test"] },
  "two jobs of one run, one still running": { rollup: [jobOf("111/job/1", "", T1), jobOf("111/job/2", "SUCCESS", T2)], pass: ["ci / test"], open: ["ci / test"] },
  "a run that failed, then a newer run that passed": { rollup: [jobOf("111/job/1", "FAILURE", T1), jobOf("222/job/3", "SUCCESS", T2)], pass: ["ci / test"] },
  "a run with one of two jobs failed, then a newer run with both passed": { rollup: [jobOf("111/job/1", "FAILURE", T1), jobOf("111/job/2", "SUCCESS", T1), jobOf("222/job/3", "SUCCESS", T2), jobOf("222/job/4", "SUCCESS", T2)], pass: ["ci / test", "ci / test"] },
  // A skipped job ran nothing (an `if:` that was false for the newer event), so a run of skipped jobs alone replaces no other.
  "failed, then skipped": { rollup: [checkRun("ci", "lint", "FAILURE", T1), checkRun("ci", "lint", "SKIPPED", T2)], pass: ["ci / lint"], fail: ["ci / lint"] },
  "cancelled, then skipped": { rollup: [checkRun("ci", "lint", "CANCELLED", T1), checkRun("ci", "lint", "SKIPPED", T2)], pass: ["ci / lint"], fail: ["ci / lint"] },
  "running, then skipped": { rollup: [openRun("ci", "lint", "IN_PROGRESS", T1), checkRun("ci", "lint", "SKIPPED", T2)], pass: ["ci / lint"], open: ["ci / lint"] },
  "passed, then skipped": { rollup: [checkRun("ci", "lint", "SUCCESS", T1), checkRun("ci", "lint", "SKIPPED", T2)], pass: ["ci / lint", "ci / lint"] },
  "failed, then passed, then skipped": { rollup: [checkRun("ci", "lint", "FAILURE", T1), checkRun("ci", "lint", "SUCCESS", T2), checkRun("ci", "lint", "SKIPPED", T3)], pass: ["ci / lint", "ci / lint"] },
  "skipped, then passed": { rollup: [checkRun("ci", "lint", "SKIPPED", T1), checkRun("ci", "lint", "SUCCESS", T2)], pass: ["ci / lint"] },
  "skipped, and no other run": { rollup: [checkRun("ci", "lint", "SKIPPED", T1)], pass: ["ci / lint"] },
  "a run that failed, then a newer run with one of two jobs skipped": { rollup: [jobOf("111/job/1", "FAILURE", T1), jobOf("222/job/3", "SKIPPED", T2), jobOf("222/job/4", "SUCCESS", T2)], pass: ["ci / test", "ci / test"] },
  // A run replaces another only when all its jobs started later: a late job of the older run hides nothing of the newer one, nor the other way round.
  "a run that failed between the two jobs of an older run that passed": { rollup: [jobOf("111/job/1", "SUCCESS", T1), jobOf("222/job/3", "FAILURE", T2), jobOf("111/job/2", "SUCCESS", T3)], pass: ["ci / test", "ci / test"], fail: ["ci / test"] },
  "a run that still runs, started between the two jobs of an older run that passed": { rollup: [jobOf("111/job/1", "SUCCESS", T1), jobOf("222/job/3", "", T2), jobOf("111/job/2", "SUCCESS", T3)], pass: ["ci / test", "ci / test"], open: ["ci / test"] },
  "a run with one of two jobs failed, and a newer run that passed before the other started": { rollup: [jobOf("111/job/1", "FAILURE", T1), jobOf("222/job/3", "SUCCESS", T2), jobOf("111/job/2", "SUCCESS", T3)], pass: ["ci / test", "ci / test"], fail: ["ci / test"] },
  "a run whose second job started with a newer run, its first one failed": { rollup: [jobOf("111/job/1", "FAILURE", T1), jobOf("111/job/2", "SUCCESS", T2), jobOf("222/job/3", "SUCCESS", T2)], pass: ["ci / test", "ci / test"], fail: ["ci / test"] },
  "commit statuses": { rollup: [checkRun("ci", "lint", "SUCCESS", T1), { __typename: "StatusContext", context: "deploy", state: "SUCCESS", startedAt: T1 }, { __typename: "StatusContext", context: "preview", state: "ERROR", startedAt: T1 }], pass: ["ci / lint", "deploy"], fail: ["preview"] },
  "a commit status still pending": { rollup: [{ __typename: "StatusContext", context: "deploy", state: "PENDING", startedAt: T1 }], open: ["deploy"] }
};

// For a `gh` that is a shell script: `show <command>` prints what the command prints, coloured as the real gh colours its JSON,
// into a pipe too, when one of these variables is set.
const SHOW = `show() { if [ "\${CLICOLOR_FORCE:-0}$GH_FORCE_TTY" = 0 ]; then "$@"; else printf '\\033[1;37m'; "$@"; printf '\\033[m\\n'; fi; }\n`;
const COLOURED = [{ CLICOLOR_FORCE: "1" }, { GH_FORCE_TTY: "100" }];

// What one cycle of a sync.cjs writes into live.js for open pull requests with these rollups, in their order. `gh` is a script.
function livePrs(sync, rollups, env = {}) {
  const fs = require("node:fs"), os = require("node:os"), path = require("node:path"), ctx = { window: {} };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "live-prs-"));
  try {
    fs.copyFileSync(sync, path.join(dir, "sync.cjs"));
    fs.writeFileSync(path.join(dir, "gh"), `#!/bin/sh\n${SHOW}show cat "$GH_DIR/$3.json"\n`, { mode: 0o755 });
    rollups.forEach((statusCheckRollup, i) => fs.writeFileSync(path.join(dir, `${i + 1}.json`), JSON.stringify({ state: "OPEN", mergeStateStatus: "CLEAN", reviewDecision: "", headRefOid: "abc", statusCheckRollup })));
    const items = rollups.map((_, i) => ({ id: `N${i + 1}`, status: "ready", pr: i + 1 }));
    fs.writeFileSync(path.join(dir, "state.js"), `window.HUB_STATE = ${JSON.stringify({ v: 2, runtime: "claude-app", lanes: [{ items }] })};\n`);
    require("node:child_process").execFileSync(process.execPath, [path.join(dir, "sync.cjs"), "--once"], { timeout: 30000,
      env: { ...process.env, PATH: dir + path.delimiter + process.env.PATH, GH_DIR: dir, VERA_TRANSCRIPTS: dir, ...env } });
    require("node:vm").runInNewContext(fs.readFileSync(path.join(dir, "live.js"), "utf8"), ctx);
    const live = JSON.parse(JSON.stringify(ctx.window.HUB_LIVE)); // plain objects of this realm
    if (live.errors.length) throw new Error(live.errors.join("; "));
    return rollups.map((_, i) => live.prs[`N${i + 1}`]);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

// A `gh` for the folder bin that answers `gh pr view <n> --repo <repo>` with what gh(repo, n, answer) set: an open, clean
// pull request whose CI passed, with the fields of answer over it, or an error for null. late: this answer comes after the others.
function fakeGh(bin) {
  const fs = require("node:fs"), path = require("node:path");
  const put = (name, text, mode = 0o644) => { fs.writeFileSync(path.join(bin, name + ".tmp"), text, { mode }); fs.renameSync(path.join(bin, name + ".tmp"), path.join(bin, name)); };
  put("gh", `#!/bin/sh\nf="${bin}/$(echo "$5-$3" | tr / -)"\n[ -f "$f.late" ] && sleep 0.3\ncat "$f.json" 2>/dev/null || { echo "HTTP 502" >&2; exit 1; }\n`, 0o755);
  return (repo, n, answer, late) => {
    const name = `${repo.replace("/", "-")}-${n}`;
    fs.rmSync(path.join(bin, name + ".late"), { force: true });
    if (late) put(name + ".late", "");
    if (answer) put(name + ".json", JSON.stringify({ state: "OPEN", mergeStateStatus: "CLEAN", reviewDecision: "", headRefOid: "abc", statusCheckRollup: [checkRun("ci", "test", "SUCCESS", T1)], ...answer }));
    else fs.rmSync(path.join(bin, name + ".json"), { force: true });
  };
}

// Git settings that change what git prints, lists, or applies, as the text of a gitconfig: each alone, then all of them
// together. DIFFT is a program that prints text for people in place of a diff, as difftastic does; the driver "nb" is the one
// that gitLab's .gitattributes gives to *.nb.
const GIT_SETTINGS = {
  "no setting": "",
  "diff.external": "[diff]\nexternal = DIFFT\n",
  "color.ui=always": "[color]\nui = always\n",
  "diff.noprefix=true": "[diff]\nnoprefix = true\n",
  "a diff driver": '[diff "nb"]\ncommand = DIFFT\n',
  "status.showUntrackedFiles=no": "[status]\nshowUntrackedFiles = no\n",
  "apply.whitespace=fix": "[apply]\nwhitespace = fix\n",
  "apply.whitespace=error": "[apply]\nwhitespace = error\n",
  "submodule.recurse=true": "[submodule]\nrecurse = true\n",
  "submodule.<name>.ignore=all": '[submodule "vendor"]\nignore = all\n[submodule "inner"]\nignore = all\n',
  "diff.ignoreSubmodules=all": "[diff]\nignoreSubmodules = all\n",
};
GIT_SETTINGS["all, apply.whitespace=error"] = Object.values(GIT_SETTINGS).join(""); // the last value of a setting holds
GIT_SETTINGS["all, apply.whitespace=fix"] = GIT_SETTINGS["all, apply.whitespace=error"] + GIT_SETTINGS["apply.whitespace=fix"];

// A hub folder and a repo with one commit in a temp folder, removed after the test, and a git that reads no setting but the
// ones use(name) gave it: not the machine's own config, and not its global ignore file either.
function gitLab(t) {
  const fs = require("node:fs"), os = require("node:os"), path = require("node:path");
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "git-lab-")));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const wt = path.join(root, "wt"), hub = path.join(root, "hub"), config = path.join(root, "gitconfig"), difft = path.join(root, "difft");
  for (const d of [wt, path.join(hub, "handoff")]) fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(difft, '#!/bin/sh\necho "$1 --- Text"\n', { mode: 0o755 });
  const env = { ...process.env, HOME: root, XDG_CONFIG_HOME: root, GIT_CONFIG_GLOBAL: config, GIT_CONFIG_NOSYSTEM: "1",
    GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.com" };
  const use = (name) => fs.writeFileSync(config, GIT_SETTINGS[name].split("DIFFT").join(difft));
  const sh = (cmd, dir = wt, extra = {}) => {
    const r = require("node:child_process").spawnSync("sh", ["-c", cmd], { cwd: dir, env: { ...env, ...extra }, encoding: "utf8" });
    return { code: r.status, out: r.stdout, err: r.stderr };
  };
  const write = (files, dir = wt) => {
    for (const [name, body] of Object.entries(files)) {
      const file = path.join(dir, name);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, body);
    }
  };
  // The tree of every file git does not ignore, from an index of its own: the worktree's index stays as it is.
  let n = 0;
  const tree = (dir = wt) => sh("git add -A 2>/dev/null && git write-tree", dir, { GIT_INDEX_FILE: path.join(root, `index-${++n}`) }).out.trim();
  use("no setting");
  write({ ".gitattributes": "*.nb diff=nb\n", "app.txt": "one\ntwo \nthree\n", "other.txt": "other\n", "gone.txt": "gone\n", "run.sh": "echo hi\n",
    "logo.bin": Buffer.from([0, 1, 2, 255, 0]), "end.txt": "a\nb", "book.nb": "{}\n" });
  sh("git init -q -b main && git add -A && git commit -qm base");
  // Work of every kind, none of it staged: text with whitespace errors, in the committed lines too, a file with a diff driver, a binary file, a deleted
  // one, a changed mode, no newline at the end, and new files, one of them empty.
  const work = () => {
    write({ "app.txt": "one\ntwo  \n \tthree\n\n\n", "logo.bin": Buffer.from([0, 9, 255, 0, 7]), "end.txt": "a\nc", "book.nb": "{ }\n",
      "src/new.txt": "new \nfile", "src/new.bin": Buffer.from([1, 0, 3]), "src/empty.txt": "" });
    fs.rmSync(path.join(wt, "gone.txt"));
    fs.chmodSync(path.join(wt, "run.sh"), 0o755);
  };
  // A submodule at vendor/, with one of its own at vendor/inner/, that the work moved to a new commit, the one it returns, with
  // a change in it that is not committed.
  const vendor = () => {
    const submodule = "git -c protocol.file.allow=always submodule --quiet", sub = path.join(wt, "vendor");
    for (const [name, more] of [["inner", ""], ["lib", `&& ${submodule} add ../inner && git commit -qm inner`]]) {
      write({ [`${name}/file.txt`]: "v1\n" }, root);
      sh(`git init -q -b main && git add -A && git commit -qm v1 ${more}`, path.join(root, name));
    }
    sh(`${submodule} add ../lib vendor && ${submodule} update --init --recursive && git commit -qm vendor`);
    write({ "file.txt": "v2\n" }, sub);
    sh("git commit -qam v2", sub);
    write({ "file.txt": "not committed\n" }, sub);
    return sh("git rev-parse HEAD", sub).out.trim();
  };
  return { root, wt, hub, use, sh, write, tree, work, vendor };
}

// An `orca` for the folder bin that keeps receipts as Orca 1.4.318 does: a send with a --retry-request id it stored before
// is answered from that receipt and stores nothing, and the same id with another text is refused. mode(m) says how a send
// goes from now on: "ok"; "lost" (stored, then exit 1); "hang" (stored, then no answer); "down" (fails before it stores);
// "old" (does not know the option); "quit" (Orca quit before it answered the first id: that id's outcome stays unknown);
// "unknown" (every id's does); "mismatch" (the id was used before). tries() gives every send, stored() the messages kept.
function orcaMain(bin, args) {
  const fs = require("fs"), rows = f => { try { return fs.readFileSync(bin + "/" + f, "utf8").split("\n").filter(Boolean).map(l => JSON.parse(l)); } catch { return []; } };
  const add = (f, x) => fs.appendFileSync(bin + "/" + f, JSON.stringify(x) + "\n"), fail = (code, why) => { console.error(`error: ${code}: ${why}`); process.exit(1); };
  if (args[1] !== "send") return console.log("{}");
  const opt = k => args.includes(k) ? args[args.indexOf(k) + 1] : null, [mode = "ok"] = rows("mode"), first = rows("tries")[0];
  const m = { id: opt("--retry-request"), subject: opt("--subject"), body: opt("--body") }, was = m.id && rows("stored").find(x => x.id === m.id);
  add("tries", m);
  if (mode === "down") fail("runtime_unavailable", "Orca is not running.");
  if (mode === "old" && m.id) fail("invalid_argument", "Unknown flag --retry-request for command: orchestration send");
  if (mode === "quit" && !first) fail("runtime_unavailable", "Orca closed the connection.");
  if (mode === "unknown" || (mode === "quit" && m.id === first.id)) fail("operation_unknown", `Mutation ${m.id} may have been accepted before restart.`);
  if (mode === "mismatch" || (was && (was.subject !== m.subject || was.body !== m.body))) fail("request_mismatch", `Mutation request ${m.id} was already used with different input.`);
  if (!was) add("stored", m);
  if (mode === "lost") fail("runtime_timeout", "Orca did not answer.");
  if (mode === "hang") return setTimeout(() => {}, 60000);
  console.log("Sent msg_1");
}
function fakeOrca(bin) {
  const fs = require("node:fs"), path = require("node:path"), file = f => path.join(bin, f);
  fs.writeFileSync(file("orca.cjs"), `(${orcaMain})(${JSON.stringify(bin)}, process.argv.slice(2));\n`);
  fs.writeFileSync(file("orca"), `#!/bin/sh\nexec "${process.execPath}" "${file("orca.cjs")}" "$@"\n`, { mode: 0o755 });
  const rows = f => { try { return fs.readFileSync(file(f), "utf8").split("\n").filter(Boolean).map(l => JSON.parse(l)); } catch { return []; } };
  return { mode: m => fs.writeFileSync(file("mode"), JSON.stringify(m)), tries: () => rows("tries"), stored: () => rows("stored") };
}

// The two copies of the hub skill's files, root and preview, differ by the channel's names, by the version in sync.cjs, and by
// the lines each dashboard has under <body>: the preview's strip (#vc), the root's own place for the update notice (#vs).
// What is left of either copy after taking those back is what both must hold.
const unchannel = text => text.replace(/\n<style>#v[cs]\{.*\n<div id="v[cs]">.*/, "").replaceAll("vera-canary", "vera").replaceAll("VERA_CANARY", "VERA")
  .replace("main/canary/", "main/").replace(/(const OWN_VERSION = )"[^"]*"/, '$1""');

// A file of the root's skills/hub as the preview packages it before the channel's names go in: with the experiments that
// tools/canary/profile.json names applied to it, as tools/package-canary.cjs applies them. With no experiment it is the
// root's own file. A test that says the two channels hold the same file compares the preview's copy with this one: the
// preview then differs from Stable by its experiments and its names and by nothing else, and an experiment that changes
// the file does not turn every such test red.
let withExperiments = null;
function asPreview(name) {
  const fs = require("node:fs"), os = require("node:os"), path = require("node:path"), { execFileSync } = require("node:child_process");
  const root = path.join(__dirname, ".."), { features } = JSON.parse(fs.readFileSync(path.join(root, "tools/canary/profile.json"), "utf8"));
  if (!features.length) return fs.readFileSync(path.join(root, "skills/hub", name), "utf8");
  if (!withExperiments) {
    withExperiments = fs.mkdtempSync(path.join(os.tmpdir(), "vera-as-preview-"));
    process.on("exit", () => fs.rmSync(withExperiments, { recursive: true, force: true }));
    fs.cpSync(path.join(root, "skills/hub"), path.join(withExperiments, "skills/hub"), { recursive: true });
    execFileSync("git", ["apply", "--no-index", ...features.map(feature => path.join(root, "tools/canary", `${feature}.patch`))], { cwd: withExperiments });
  }
  return fs.readFileSync(path.join(withExperiments, "skills/hub", name), "utf8");
}

// A tag that moved on origin, in a clone that fetches every tag: git then refuses the tag, and every plain fetch exits 1.
function movedTag(h, git) {
  const { spawnSync } = require("node:child_process"), assert = require("node:assert");
  git(h.origin, "tag", "nightly", "main");
  git(h.wt, "config", "remote.origin.tagOpt", "--tags");
  spawnSync("git", ["fetch", "-q", "origin"], { cwd: h.wt }); // another ref may fail already
  git(h.origin, "tag", "-f", "nightly", git(h.origin, "commit-tree", "-m", "later", "main^{tree}"));
  assert.strictEqual(spawnSync("git", ["fetch", "-q", "origin"], { cwd: h.wt }).status, 1);
}

// `node` in this folder is from now on a launcher, as Volta's: it starts the real one as its child with the same words, and ends with it. note: a folder for its exit code and the process above it.
const launcher = (bin, note) => require("node:fs").writeFileSync(require("node:path").join(bin, "node"), `#!${process.execPath}
const note = (name, n) => ${note ? `require("node:fs").writeFileSync(${JSON.stringify(note + "/")} + name, String(n))` : "0"};
note("above", process.ppid), require("node:child_process").spawn(process.execPath, process.argv.slice(2), { stdio: "inherit" }).on("close", c => { note("code", c); process.exit(c ?? 1); });
`, { mode: 0o755 });

module.exports = { movedTag, unchannel, asPreview, sleep, until, atEnd, wholeFetch, shownNow, publishDecision, FAKE_PLANNOTATOR, fakeOrca, ROLLUPS, SHOW, COLOURED, livePrs, fakeGh, GIT_SETTINGS, gitLab, launcher };
