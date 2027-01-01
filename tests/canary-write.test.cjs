require("./git-env.cjs");
// `node tools/package-canary.cjs --write` makes the packaged preview under canary/ what the root sources, the profile and
// the patches build, whatever state the copy was in, and leaves it alone when it cannot (#732). Every case runs in a
// copy of what the packager reads, never on this repository's own canary/.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync, spawnSync } = require("node:child_process");
const root = path.resolve(__dirname, "..");

const SKILL = "canary/skills/hub/SKILL.md", SCRIPT = "skills/hub/scripts/statecheck.cjs";
const CONFLICT = "<<<<<<< HEAD\nours\n=======\ntheirs\n>>>>>>> other\n";
const NO_PLACE = "diff --git a/skills/hub/SKILL.md b/skills/hub/SKILL.md\n--- a/skills/hub/SKILL.md\n+++ b/skills/hub/SKILL.md\n@@ -1 +1 @@\n-No such line.\n+Changed.\n";

function lab(t) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "vera-write-")), dir = path.join(base, "vera"), temp = path.join(base, "temp");
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  for (const entry of ["tools/package-canary.cjs", "tools/canary", "canary", ".claude-plugin", "skills/hub", "hooks", "LICENSE"])
    fs.cpSync(path.join(root, entry), path.join(dir, entry), { recursive: true });
  fs.mkdirSync(temp); // where the packager builds, to see that it leaves nothing there
  const at = file => path.join(dir, file), read = file => fs.readFileSync(at(file), "utf8");
  const run = (...args) => spawnSync(process.execPath, ["tools/package-canary.cjs", ...args], { cwd: dir, encoding: "utf8", env: { ...process.env, TMPDIR: temp } });
  // Without maintenance: git starts it in the background after a commit, where it still wrote into the folder that the test removes (#866).
  const git = (...args) => spawnSync("git", ["-c", "maintenance.auto=false", "-c", "user.name=T", "-c", "user.email=t@example.com", ...args],
    { cwd: dir, encoding: "utf8", env: { ...process.env, GIT_CONFIG_GLOBAL: os.devNull, GIT_CONFIG_SYSTEM: os.devNull } });
  // Every entry below a folder with its kind, its mode and its content.
  const tree = (folder = "canary") => Object.fromEntries(fs.readdirSync(at(folder), { recursive: true }).sort().map(name => {
    const file = path.join(at(folder), name), stat = fs.lstatSync(file);
    return [name, stat.isSymbolicLink() ? "link " + fs.readlinkSync(file) : stat.isDirectory() ? "folder" : (stat.mode & 0o777).toString(8) + " " + fs.readFileSync(file, "latin1")];
  }));
  const experiment = (name, patch) => {
    const profile = JSON.parse(read("tools/canary/profile.json"));
    fs.writeFileSync(at("tools/canary/profile.json"), JSON.stringify({ ...profile, features: [...profile.features, name] }));
    fs.writeFileSync(at(`tools/canary/${name}.patch`), patch);
  };
  const written = () => {
    const r = run("--write");
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stderr, /^Canary [^\n]+\n$/, "one line");
    const check = run("--check");
    assert.equal(check.status, 0, check.stderr);
    assert.deepEqual(fs.readdirSync(temp), [], "nothing is left of the build");
    return r.stderr;
  };
  // Refused for a reason that names `why`, with canary/ and the sources as they were.
  const refused = why => {
    const before = [tree(), tree("skills"), tree("tools")], r = run("--write");
    assert.equal(r.status, 1, r.stderr);
    assert.match(r.stderr, why);
    assert.deepEqual([tree(), tree("skills"), tree("tools")], before);
    assert.doesNotMatch(r.stderr, /partly written/);
    assert.deepEqual(fs.readdirSync(temp), []);
  };
  return { dir, at, read, run, git, tree, experiment, written, refused };
}

test("--write replaces a changed and a conflicted file, writes a missing one, removes an extra one and keeps the README", t => {
  const l = lab(t);
  fs.appendFileSync(l.at("canary/README.md"), "\nA line of the maintainer's own.\n");
  const right = l.tree();
  assert.match(l.written(), /matches/, "a copy that is right stays, and the line says so");
  assert.deepEqual(l.tree(), right);
  fs.appendFileSync(l.at("canary/LICENSE"), "changed\n");
  fs.writeFileSync(l.at(SKILL), CONFLICT);
  fs.rmSync(l.at("canary/hooks"), { recursive: true });
  fs.writeFileSync(l.at("canary/skills/hub/scripts/obsolete.cjs"), "");
  fs.mkdirSync(l.at("canary/old/deep"), { recursive: true });
  fs.writeFileSync(l.at("canary/old/deep/file.md"), "");
  fs.renameSync(l.at("canary/skills/hub/VERSION"), l.at("canary/skills/hub/version")); // one file on a disk that ignores case
  const said = l.written();
  assert.deepEqual(l.tree(), right);
  for (const part of [/changed [^;]*LICENSE/, /changed [^;]*skills\/hub\/SKILL\.md/, /added [^;]*hooks\/hooks\.json/, /removed [^;]*skills\/hub\/scripts\/obsolete\.cjs/, /removed [^;]*old/])
    assert.match(said, part);
  fs.rmSync(l.at("canary"), { recursive: true });
  l.written();
  const { "README.md": readme, ...generated } = right;
  assert.deepEqual(l.tree(), generated, "with no copy at all, everything but the README is built");
});

test("--write gives each file the mode of the build", t => {
  const l = lab(t), name = "canary/" + SCRIPT;
  fs.chmodSync(l.at(SCRIPT), 0o755);
  fs.chmodSync(l.at("canary/LICENSE"), 0o755);
  l.written();
  assert.equal(fs.statSync(l.at(name)).mode & 0o777, 0o755);
  assert.equal(fs.statSync(l.at("canary/LICENSE")).mode & 0o777, fs.statSync(l.at("LICENSE")).mode & 0o777);
});

// A copy written through a link would change what the link leads to: here the root sources themselves.
test("--write replaces a link, a folder and a file that stand in each other's place, and writes nothing through a link", t => {
  const l = lab(t), right = l.tree(), sources = l.tree("skills");
  fs.rmSync(l.at("canary/skills"), { recursive: true });
  fs.symlinkSync("../skills", l.at("canary/skills"));
  fs.rmSync(l.at("canary/hooks"), { recursive: true });
  fs.writeFileSync(l.at("canary/hooks"), "a file in the place of a folder");
  fs.rmSync(l.at("canary/LICENSE"));
  fs.mkdirSync(l.at("canary/LICENSE"));
  fs.symlinkSync("nowhere", l.at("canary/broken"));
  l.written();
  assert.deepEqual(l.tree(), right);
  assert.deepEqual(l.tree("skills"), sources);
  fs.renameSync(l.at("canary"), l.at("elsewhere"));
  fs.symlinkSync("elsewhere", l.at("canary"));
  l.refused(/Unexpected symlink: .*canary/);
});

// A checkout can hold hard links, as a copy made with `cp -l` does: the other name of the file may be a root source.
test("--write replaces a file that is a hard link, and leaves the content of its other name", t => {
  const l = lab(t), right = l.tree();
  fs.writeFileSync(l.at("other.md"), "the other name's own text\n");
  fs.rmSync(l.at(SKILL));
  fs.linkSync(l.at("other.md"), l.at(SKILL));
  assert.match(l.written(), /changed skills\/hub\/SKILL\.md\n/);
  assert.equal(l.read("other.md"), "the other name's own text\n");
  assert.deepEqual(l.tree(), right);
});

test("a write that fails half way says that the copy may be incomplete and what repairs it, and --write then does", t => {
  const l = lab(t), right = l.tree(), folder = l.at("canary/skills/hub/scripts");
  fs.appendFileSync(l.at("canary/LICENSE"), "drift\n");
  fs.writeFileSync(l.at("canary/extra.md"), "extra");
  fs.appendFileSync(path.join(folder, "statecheck.cjs"), "// drift\n");
  fs.chmodSync(folder, 0o555); // no file in it can be replaced
  const r = l.run("--write");
  fs.chmodSync(folder, 0o755);
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stderr, /Error: EACCES[^\n]*statecheck\.cjs/, "the cause comes first");
  assert.match(r.stderr, /canary\/ may now be only partly written: do not git add it\. Solve this and run node tools\/package-canary\.cjs --write again, which writes what is missing/);
  assert.ok(!fs.existsSync(l.at("canary/extra.md")) && l.read("canary/LICENSE") === l.read("LICENSE"), "the write had begun");
  assert.deepEqual(fs.readdirSync(l.at("../temp")), [], "nothing is left of the build");
  assert.equal(l.run("--check").status, 1);
  l.written();
  assert.deepEqual(l.tree(), right);
});

test("a merge conflict in the copy is solved by the root file, --write and git add canary", t => {
  const l = lab(t), ok = (...args) => { const r = l.git(...args); assert.equal(r.status, 0, r.stderr + r.stdout); return r.stdout; };
  const change = line => { fs.writeFileSync(l.at(SCRIPT), source.replace(/\n/, `\n// ${line}\n`)); fs.writeFileSync(l.at("canary/" + SCRIPT), copy.replace(/\n/, `\n// ${line}\n`)); };
  const source = l.read(SCRIPT), copy = l.read("canary/" + SCRIPT);
  ok("init", "-q", "-b", "main");
  ok("add", "-A"); ok("commit", "-qm", "base");
  ok("switch", "-qc", "other"); change("theirs"); ok("commit", "-qam", "theirs");
  ok("switch", "-q", "main"); change("ours"); ok("commit", "-qam", "ours");
  assert.equal(l.git("merge", "other").status, 1, "the merge stops");
  const unmerged = () => ok("diff", "--name-only", "--diff-filter=U").trim().split("\n").filter(Boolean);
  assert.deepEqual(unmerged(), ["canary/" + SCRIPT, SCRIPT]);
  l.refused(/skills\/hub\/scripts\/statecheck\.cjs/);
  fs.writeFileSync(l.at(SCRIPT), source.replace(/\n/, "\n// ours and theirs\n"));
  l.refused(/unmerged[^\n]*: skills\/hub\/scripts\/statecheck\.cjs/); // its markers are gone, and git still waits for `git add`
  ok("add", SCRIPT);
  assert.deepEqual(unmerged(), ["canary/" + SCRIPT]);
  assert.match(l.written(), /changed skills\/hub\/scripts\/statecheck\.cjs/);
  ok("add", "canary");
  assert.deepEqual(unmerged(), []);
  ok("commit", "-qm", "merged");
  assert.equal(ok("status", "--porcelain"), "");
  assert.equal(l.git("grep", "-nE", "^(<{7}|>{7}) ", "--", "canary", "skills").stdout, "", "no conflict marker left");
  assert.match(l.read("canary/" + SCRIPT), /\/\/ ours and theirs\n/);
  fs.writeFileSync(l.at(".git/index"), "no index");
  l.refused(/Git cannot say which sources are unmerged/);
});

test("a patch that does not apply is named, and canary/ stays as it was with its conflicts", t => {
  const l = lab(t);
  fs.writeFileSync(l.at(SKILL), CONFLICT);
  fs.writeFileSync(l.at("canary/extra.md"), "extra");
  fs.rmSync(l.at("canary/LICENSE"));
  l.experiment("lost", NO_PLACE);
  l.refused(/The patch lost does not apply/);
});

test("a conflict marker in a source is refused with the file's name", t => {
  const l = lab(t);
  fs.appendFileSync(l.at("canary/LICENSE"), "drift\n"); // what a build that went on would put right
  for (const file of ["LICENSE", "hooks/hooks.json", "skills/hub/SKILL.md", ".claude-plugin/plugin.json", "tools/canary/profile.json", "tools/canary/view-settings.patch"]) {
    const text = l.read(file), named = RegExp("conflict markers: " + file.replaceAll(".", "\\."));
    for (const marks of [CONFLICT, CONFLICT.replaceAll("\n", "\r\n"), "=======\n", ...(file.endsWith(".patch") ? [CONFLICT.replace(/^/gm, "+")] : [])]) {
      fs.writeFileSync(l.at(file), text + marks);
      l.refused(named);
    }
    fs.writeFileSync(l.at(file), text);
  }
  l.written();
});

test("--write takes no argument", t => {
  const l = lab(t);
  fs.appendFileSync(l.at("canary/LICENSE"), "drift\n");
  const before = l.tree(), r = l.run("--write", "canary");
  assert.equal(r.status, 1);
  assert.match(r.stderr, /Pass --check, --write, --promotion <features\.\.\.>, or a new directory/);
  assert.deepEqual(l.tree(), before);
});

test("the guides say when to use --write and how a conflict in the copy is solved with it", () => {
  for (const file of ["canary/README.md", "docs/maintaining-channels.md"]) {
    const text = fs.readFileSync(path.join(root, file), "utf8");
    assert.match(text, /node tools\/package-canary\.cjs --write/, file);
    assert.match(text, /conflict[^\n]*`git add canary`/, file);
    assert.match(text, /and `git add` them, and (this README|`canary\/README\.md`) if it conflicts, since the command leaves it as it is/, `${file}: the README is solved first`);
  }
});
