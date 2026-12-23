"use strict";
// What the tests that run another process share. Not a test: `node --test` runs only the *.test.cjs files of this folder.
// A test that must see another process reach a state waits for that state with until, never for a fixed time: a slow
// machine then makes the test slower, not red.
const sleep = ms => new Promise(r => setTimeout(r, ms));

// Waits until fn() gives a truthy value and returns that value; after ms, throws an error that names what it waited for.
// 8 s by default: under the 30 s that a test gives itself, so a test that waits two or three times fails with this
// message, not with the runner's timeout.
async function until(what, fn, ms = 8000) {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error(`timed out after ${ms} ms waiting for ${what}`);
    await sleep(25);
  }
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
fs.appendFileSync(process.env.FAKE_PN_RECORD, JSON.stringify({ args, browser: process.env.PLANNOTATOR_BROWSER, ready: process.env.PLANNOTATOR_READY_FILE, cwd: process.cwd(), pid: process.pid }) + "\\n");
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
    console.error("Resolved: spec.md\\n\\n  Plannotator session ready: " + (process.env.FAKE_PN_NOREADY ? url : "http://localhost:1"));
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

module.exports = { sleep, until, publishDecision, FAKE_PLANNOTATOR, GIT_SETTINGS, gitLab };
