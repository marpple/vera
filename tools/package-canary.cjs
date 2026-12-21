// Build from the working tree. The feature patches contain no channel identity.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { version, features } = require("./canary/profile.json");
const root = path.resolve(__dirname, "..");
const [command, ...args] = process.argv.slice(2);
function fail(message) { throw Error(message); }
const files = dir => fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
  const file = path.join(dir, entry.name);
  if (entry.isSymbolicLink()) fail("Unexpected symlink: " + file);
  return entry.isDirectory() ? files(file) : [file];
});

function namespace(target) {
  const source = fs.readFileSync(target, "utf8");
  let text = source.replaceAll("vera:hub", "vera-canary:hub").replaceAll("vera@mco", "vera-canary@mco")
    .replaceAll("vera-hubs", "vera-canary-hubs").replaceAll("/_hub/", "/_hub-canary/")
    .replaceAll("Vera Hub", "Vera Canary Hub")
    .replace("main/.claude-plugin/plugin.json", "main/canary/.claude-plugin/plugin.json")
    .replaceAll("update: Vera ", "update: Vera Canary ")
    .replaceAll("VERA_LATEST_URL", "VERA_CANARY_LATEST_URL")
    .replace("npx skills update hub", "update vera-canary through the mco marketplace")
    .replace("# Vera hub\n", "# Vera Canary hub\n\nUse only Canary folders and namespaced invocations. Never resume, upgrade or clean a stable hub. Use a separate worktree and a unique slug; if the same task already runs on stable, stop and ask.\n")
    .replace("/hub <slug>` when the skill was installed without the plugin, `$vera-canary:hub <slug>` or `$hub <slug>", "$vera-canary:hub <slug>");
  if (/templates\/(dashboard|walkthrough)\.html$/.test(target)) {
    text = text.replace("<body>", '<body>\n<div style="color:#ffdc00;background:#101110;padding:6px 16px;font:700 11px monospace;letter-spacing:.12em;text-align:center">VERA CANARY</div>');
  }
  if (text !== source) fs.writeFileSync(target, text);
}

function build(dest, patches) {
  const manifest = { ...require("../.claude-plugin/plugin.json"), name: "vera-canary",
    version, description: "Opt-in Vera preview with dashboard tickets and interactive walkthroughs" };
  fs.mkdirSync(path.join(dest, ".claude-plugin"), { recursive: true });
  fs.writeFileSync(path.join(dest, ".claude-plugin/plugin.json"), JSON.stringify(manifest, null, 2) + "\n");
  for (const file of ["LICENSE", "hooks", "skills/hub"])
    fs.cpSync(path.join(root, file), path.join(dest, file), { recursive: true });
  if (patches.length) execFileSync("git", ["apply", "--no-index", "--whitespace=error", ...patches], { cwd: dest });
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

function patch(name) {
  if (!/^[a-z][a-z0-9-]*$/.test(name) || !features.includes(name)) fail("Unknown feature: " + name);
  const file = path.join(__dirname, "canary", name + ".patch");
  const diff = fs.readFileSync(file, "utf8");
  const targets = execFileSync("git", ["apply", "--numstat", "-z", file], { cwd: root, encoding: "utf8" })
    .split("\0").filter(Boolean).map(row => row.split("\t")[2]);
  if (!targets.length || targets.some(name => !name.startsWith("skills/hub/") || name === "skills/hub/VERSION") ||
      /vera-canary|VERA CANARY|VERA_CANARY|^diff --git (?!a\/skills\/hub\/)/m.test(diff))
    fail("Unexpected channel identity or target in " + name);
  return file;
}

function verify() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "vera-preview-"));
  try {
    build(tmp, features.map(patch));
    check(tmp);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

if (command === "--promotion") {
  if (!args.length || new Set(args).size !== args.length) fail("Select distinct features");
  const selected = args.map(patch);
  verify();
  execFileSync("git", ["apply", "--check", "--whitespace=error", ...selected], { cwd: root });
  for (const file of selected) process.stdout.write(fs.readFileSync(file));
} else if (command === "--check" && !args.length) {
  verify();
} else {
  if (!command || command.startsWith("-") || args.length || fs.existsSync(command))
    fail("Pass --check, --promotion <features...>, or a new directory");
  const dest = path.resolve(command);
  if (["skills", "hooks", "canary"].some(dir => dest.startsWith(path.join(root, dir) + path.sep)))
    fail("Build outside source and package directories");
  build(dest, features.map(patch));
  fs.copyFileSync(path.join(root, "canary/README.md"), path.join(dest, "README.md"));
}
