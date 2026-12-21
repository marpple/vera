// Build a self-contained preview. Neither client can depend on files above the installed plugin root.
// Run from a clean checkout of the stable base, with the history of #178 available.
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const git = (...args) => execFileSync("git", args);
const pilot = "916489fa218a79272cc8e34aa8020ec4e4c655ca";
const dest = process.argv[2];
if (!dest || fs.existsSync(dest)) throw Error("Pass a new output directory, not an existing plugin");
const manifest = { ...require(path.resolve(".claude-plugin/plugin.json")), name: "vera-canary",
  version: "0.1.0", description: "Opt-in Vera preview with dashboard tickets and interactive walkthroughs" };
const patch = git("diff", pilot + "^", pilot, "--", "skills/hub");
fs.mkdirSync(path.join(dest, ".claude-plugin"), { recursive: true });
fs.writeFileSync(path.join(dest, ".claude-plugin/plugin.json"), JSON.stringify(manifest, null, 2) + "\n");
for (const file of ["LICENSE", "hooks", "skills/hub"])
  fs.cpSync(file, path.join(dest, file), { recursive: true });
execFileSync("git", ["apply", "--directory=" + dest, "-"], {input: patch});
fs.writeFileSync(path.join(dest, "skills/hub/VERSION"), manifest.version + "\n");
for (const file of git("ls-files", "skills/hub").toString().trim().split("\n")) {
  const target = path.join(dest, file);
  const source = fs.readFileSync(target, "utf8");
  let text = source.replaceAll("vera:hub", "vera-canary:hub").replaceAll("vera@mco", "vera-canary@mco")
    .replaceAll("vera-hubs", "vera-canary-hubs").replaceAll("/_hub/", "/_hub-canary/")
    .replaceAll("Vera Hub", "Vera Canary Hub")
    .replace("main/.claude-plugin/plugin.json", "main/canary/.claude-plugin/plugin.json")
    .replace("update: Vera ", "update: Vera Canary ")
    .replace("VERA_LATEST_URL", "VERA_CANARY_LATEST_URL")
    .replace("npx skills update hub", "update vera-canary through the mco marketplace")
    .replace("# Vera hub\n", "# Vera Canary hub\n\nUse only Canary folders and namespaced invocations. Never resume, upgrade or clean a stable hub. Use a separate worktree and a unique slug; if the same task already runs on stable, stop and ask.\n")
    .replace("/hub <slug>` when the skill was installed without the plugin, `$vera-canary:hub <slug>` or `$hub <slug>", "$vera-canary:hub <slug>");
  if (/templates\/(dashboard|walkthrough)\.html$/.test(file)) {
    text = text.replace("<body>", '<body>\n<div style="color:#ffdc00;background:#101110;padding:6px 16px;font:700 11px monospace;letter-spacing:.12em;text-align:center">VERA CANARY</div>');
  }
  if (text !== source) fs.writeFileSync(target, text);
}
