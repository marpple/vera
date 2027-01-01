// Build from the working tree. The feature patches contain no channel identity.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const root = path.resolve(__dirname, "..");
const [command, ...args] = process.argv.slice(2);
function fail(message) { throw Error(message); }
const files = dir => fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
  const file = path.join(dir, entry.name);
  if (entry.isSymbolicLink()) fail("Unexpected symlink: " + file);
  return entry.isDirectory() ? files(file) : [file];
});

// What the preview is built from. A build from a file that a merge left open would be wrong, and nothing would show it, so
// --write refuses one: git waits for its `git add`, or it holds a conflict marker, in a patch also as a line the patch adds.
const SOURCES = ["LICENSE", "hooks", "skills/hub", ".claude-plugin/plugin.json", "tools/canary"];
function refuseOpenSources() {
  let rows = "";
  try {
    rows = execFileSync("git", ["ls-files", "--unmerged", "-z", "--", ...SOURCES], { cwd: root, encoding: "utf8", stdio: "pipe", env: { ...process.env, LC_ALL: "C" } });
  } catch (error) {
    if (!/not a git repository/.test(error.stderr)) fail("Git cannot say which sources are unmerged: " + (error.stderr || error.message));
  }
  const unmerged = [...new Set(rows.split("\0").filter(Boolean).map(row => row.split("\t")[1]))];
  if (unmerged.length) fail("Solve these sources and git add them first, they are unmerged: " + unmerged.join(", "));
  const marked = SOURCES.flatMap(name => fs.statSync(path.join(root, name)).isDirectory() ? files(path.join(root, name)) : [path.join(root, name)])
    .filter(file => /^\+?(?:[<|>]{7} |[<|=>]{7}\r?$)/m.test(fs.readFileSync(file, "utf8"))).map(file => path.relative(root, file));
  if (marked.length) fail("Solve these sources first, they hold conflict markers: " + marked.join(", "));
}
// Before the profile is loaded, which is one of them.
if (command === "--write" && !args.length) refuseOpenSources();
const { version, features } = require("./canary/profile.json");

// Git is told that there is no repository, wherever `cwd` is: in a folder below the top of a work tree, `git apply` leaves
// out each path that is not below that folder and exits 0, also with --no-index (#729). GIT_DIR holds for every spelling
// of the path, and where GIT_DIR and GIT_WORK_TREE are both set already; GIT_CEILING_DIRECTORIES does not.
function gitApply(cwd, file, ...options) {
  try {
    return execFileSync("git", ["apply", ...options, file], { cwd, encoding: "utf8", stdio: "pipe", env: { ...process.env, GIT_DIR: os.devNull } });
  } catch (error) {
    fail("The patch " + path.basename(file, ".patch") + " does not apply: " + (error.stderr || error.message));
  }
}
// One at a time, so that the error names the patch.
function applyAll(cwd, patches) {
  for (const file of patches) gitApply(cwd, file, "--no-index", "--whitespace=error");
}

function namespace(target) {
  const source = fs.readFileSync(target, "utf8");
  let text = source.replaceAll("vera:hub", "vera-canary:hub").replaceAll("vera@mco", "vera-canary@mco")
    .replaceAll("vera-hubs", "vera-canary-hubs").replaceAll("/_hub/", "/_hub-canary/")
    .replaceAll("vera-cache", "vera-canary-cache")
    .replaceAll("Vera Hub", "Vera Canary Hub")
    .replace("main/.claude-plugin/plugin.json", "main/canary/.claude-plugin/plugin.json")
    .replaceAll("update: Vera ", "update: Vera Canary ")
    .replaceAll("VERA_LATEST_URL", "VERA_CANARY_LATEST_URL")
    .replace("npx skills update hub", "update vera-canary through the mco marketplace")
    .replace("# Vera hub\n", "# Vera Canary hub\n\nUse only Canary folders and namespaced invocations. Never resume, upgrade or clean a stable hub. Use a separate worktree and a unique slug; if the same task already runs on stable, stop and ask.\n")
    .replace("/hub <slug>` when the skill was installed without the plugin, `$vera-canary:hub <slug>` or `$hub <slug>", "$vera-canary:hub <slug>");
  // The sync asks the repository for a newer version than its own, which only the packaging knows.
  if (/templates\/sync\.cjs$/.test(target)) text = text.replace(/const OWN_VERSION = "[^"]*";/, 'const OWN_VERSION = "' + version + '";');
  if (/templates\/(dashboard|walkthrough|doc)\.html$/.test(target)) {
    // The channel mark: small, on the left edge of the page's content. At the right, the preview's version is a link to the repository.
    // On the dashboard, the place before that link is where the page's own script shows a newer version (live.js update), while the page has its own strip for it: under settings-update it has none.
    const repo = require("../.claude-plugin/plugin.json").repository, dashboard = /dashboard\.html$/.test(target), place = text.includes('<div id="vs">') ? '<span id="vera-update"></span>' : "";
    // The walkthrough and a document follow the text size set in the browser, and the strip with them: it takes a second line where one is too short. The dashboard does not yet.
    const [content, high, font, icon, link] = dashboard ? ["1200px", "height:36px", "11px", "15px", "height:100%"] : ["75rem", "flex-wrap:wrap;min-height:36px", ".6875rem", ".9375rem", "align-self:stretch"];
    const css = "#vc{display:flex;align-items:center;gap:8px;max-width:" + content + ";" + high + ";margin:0 auto;padding:0 20px;font:800 " + font + "/1 system-ui,sans-serif;letter-spacing:.16em;color:#d2d3ca}" +
      "#vc i{width:7px;height:7px;background:#ffdc00}#vc span{text-box:trim-both cap alphabetic}" +
      "#vc a{display:inline-flex;align-items:center;gap:7px;" + link + ";margin-left:auto;color:#bcbeb5;text-decoration:none;letter-spacing:.1em;transition:color .12s}" +
      "#vc a:hover,#vc a:focus-visible{color:#ffdc00}#vc svg{width:" + icon + ";height:" + icon + ";fill:currentColor}" +
      // The strip is the room over the header here: the page's own goes.
      "body{padding-top:0}" +
      (place ? "#vera-update{margin-left:auto}#vera-update+a{margin-left:0}" : "");
    // The root's own place for that notice goes: the strip holds it here.
    text = text.replace(/\n<style>#vs\{.*\n<div id="vs">.*/, "");
    text = text.replace("<body>", '<body>\n<style>' + css + '</style>\n<div id="vc"><i></i><span>VERA CANARY</span>' + place + '<a href="' + repo + '" target="_blank" rel="noopener" title="GitHub"><span>PREVIEW ' + version +
      '</span><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8z"/></svg></a></div>');
  }
  if (text !== source) fs.writeFileSync(target, text);
}

function build(dest, patches) {
  const manifest = { ...require("../.claude-plugin/plugin.json"), name: "vera-canary",
    version, description: "Opt-in Vera preview with a hub that shows what it is doing and is woken when it falls behind, and with pages that are easier to read and answer" };
  fs.mkdirSync(path.join(dest, ".claude-plugin"), { recursive: true });
  fs.writeFileSync(path.join(dest, ".claude-plugin/plugin.json"), JSON.stringify(manifest, null, 2) + "\n");
  // Codex reads this one in place of the other, and no hook then: its trust covers the whole plugin, so each release stopped every
  // new session at a question (#985). Without the name it refuses the install, without the version it lists `local` in its place.
  fs.mkdirSync(path.join(dest, ".codex-plugin"));
  fs.writeFileSync(path.join(dest, ".codex-plugin/plugin.json"), JSON.stringify({ name: manifest.name, version, hooks: {} }, null, 2) + "\n");
  for (const file of ["LICENSE", "hooks", "skills/hub"])
    fs.cpSync(path.join(root, file), path.join(dest, file), { recursive: true });
  applyAll(dest, patches);
  fs.writeFileSync(path.join(dest, "skills/hub/VERSION"), version + "\n");
  for (const target of files(path.join(dest, "skills/hub"))) namespace(target);
}

function check(dest) {
  const current = path.join(root, "canary");
  const names = dir => files(dir).map(file => path.relative(dir, file));
  const expected = names(dest);
  const actual = names(current).filter(name => name !== "README.md");
  const drift = [...new Set([...expected, ...actual])].filter(name =>
    !expected.includes(name) || !actual.includes(name) ||
    !fs.readFileSync(path.join(dest, name)).equals(fs.readFileSync(path.join(current, name))));
  if (drift.length) fail("Canary differs from shared sources and profile: " + drift.join(", "));
  console.error("Canary " + version + " matches " + expected.length + " generated files");
}

// Makes canary/ the build in dest, but for README.md, which is written by hand. What does not belong there goes first: on a
// disk that ignores case, a file whose name changed only its case would else go after it was written. A link goes and is
// never followed, and a file is replaced, not written into: either may lead to a root source.
function put(dest) {
  const current = path.join(root, "canary");
  if (fs.lstatSync(current, { throwIfNoEntry: false })?.isSymbolicLink()) fail("Unexpected symlink: " + current);
  fs.mkdirSync(current, { recursive: true });
  try { replace(dest, current); }
  catch (error) { // The one error that can leave canary/ other than it was, so it says so.
    fail(error.message + "\ncanary/ may now be only partly written: do not git add it. Solve this and run node tools/package-canary.cjs --write again, which writes what is missing; --check fails until then.");
  }
}
function replace(dest, current) {
  const names = files(dest).map(file => path.relative(dest, file)), changed = [], added = [], removed = [];
  (function clear(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name), name = path.relative(current, file);
      if (name === "README.md" || (entry.isFile() && names.includes(name))) continue;
      if (entry.isDirectory() && names.some(other => other.startsWith(name + path.sep))) { clear(file); continue; }
      if (entry.isDirectory()) fs.rmSync(file, { recursive: true });
      else fs.unlinkSync(file);
      removed.push(name);
    }
  })(current);
  for (const name of names) {
    const [from, to] = [path.join(dest, name), path.join(current, name)], had = fs.existsSync(to);
    if (had && fs.statSync(to).mode === fs.statSync(from).mode && fs.readFileSync(to).equals(fs.readFileSync(from))) continue;
    fs.rmSync(to, { force: true });
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(from, to);
    (had ? changed : added).push(name);
  }
  const did = Object.entries({ changed, added, removed }).filter(([, list]) => list.length).map(([what, list]) => what + " " + list.join(", "));
  console.error("Canary " + version + (did.length ? " written: " + did.join("; ") : " already matches " + names.length + " generated files"));
}

function patch(name) {
  if (!/^[a-z][a-z0-9-]*$/.test(name) || !features.includes(name)) fail("Unknown feature: " + name);
  const file = path.join(__dirname, "canary", name + ".patch");
  const diff = fs.readFileSync(file, "utf8");
  const targets = gitApply(root, file, "--numstat", "-z")
    .split("\0").filter(Boolean).map(row => row.split("\t")[2]);
  if (!targets.length || targets.some(name => !name.startsWith("skills/hub/") || name === "skills/hub/VERSION") ||
      /vera-canary|VERA CANARY|VERA_CANARY|^diff --git (?!a\/skills\/hub\/)/m.test(diff))
    fail("Unexpected channel identity or target in " + name);
  return file;
}

// Builds in a temporary folder and hands it to use(), so that a build that fails has touched nothing.
function withBuild(use) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "vera-preview-"));
  try {
    build(tmp, features.map(patch));
    use(tmp);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

if (command === "--promotion") {
  if (!args.length || new Set(args).size !== args.length) fail("Select distinct features");
  // In the profile's order, as build() applies them: a later patch may change the lines an earlier one wrote.
  const selected = args.map(patch).sort((a, b) => features.indexOf(path.basename(a, ".patch")) - features.indexOf(path.basename(b, ".patch")));
  withBuild(check);
  // Applied for real, to a copy: `git apply --check` with several files tries each one on the untouched tree.
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "vera-promotion-"));
  try {
    fs.cpSync(path.join(root, "skills/hub"), path.join(tmp, "skills/hub"), { recursive: true });
    applyAll(tmp, selected);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  for (const file of selected) process.stdout.write(fs.readFileSync(file));
} else if (command === "--check" && !args.length) {
  withBuild(check);
} else if (command === "--write" && !args.length) {
  withBuild(put);
} else {
  if (!command || command.startsWith("-") || args.length || fs.existsSync(command))
    fail("Pass --check, --write, --promotion <features...>, or a new directory");
  const dest = path.resolve(command);
  if (["skills", "hooks", "canary"].some(dir => dest.startsWith(path.join(root, dir) + path.sep)))
    fail("Build outside source and package directories");
  build(dest, features.map(patch));
  fs.copyFileSync(path.join(root, "canary/README.md"), path.join(dest, "README.md"));
}
