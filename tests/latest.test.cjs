"use strict";
// Keeps true: latest.cjs, run by a starting or resuming hub, prints one `update:` line with the commands for the install
// it runs from when `main` holds a newer version, and nothing otherwise: when this copy is current or ahead, when the
// lookup fails or is too slow, or when VERA_UPDATE_CHECK=0, in which case it makes no request. It always exits 0.
const { test, before, after } = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const { execFile } = require("node:child_process");

const ROOT = path.join(__dirname, "..");
const SCRIPT = path.join(ROOT, "skills", "hub", "scripts", "latest.cjs");
const dirs = [];
const tmp = name => { const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), name))); dirs.push(d); return d; };

// The server stands in for main's plugin.json: GET /v/<version> answers that version, /404 a 404, /bad text that is
// not JSON, /hang never answers. It counts the requests it gets.
let server, base, requests = 0;
const hung = [];
before(async () => {
  server = http.createServer((req, res) => {
    requests++;
    const m = req.url.match(/^\/v\/(.+)$/);
    if (m) { res.setHeader("content-type", "application/json"); res.end(JSON.stringify({ name: "vera", version: decodeURIComponent(m[1]) })); }
    else if (req.url === "/404") { res.statusCode = 404; res.end("404: Not Found"); }
    else if (req.url === "/bad") res.end("<html>not json</html>");
    else if (req.url === "/moved") { res.statusCode = 301; res.setHeader("location", "/v/0.12.0"); res.end(); }
    else if (req.url === "/huge") res.end(JSON.stringify({ version: "0.12.0", pad: "x".repeat(200 * 1024) }));
    else if (req.url === "/hang") hung.push(res);
    else { res.statusCode = 500; res.end(); }
  });
  await new Promise(r => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => {
  for (const res of hung) res.destroy();
  server.close();
  for (const d of dirs) fs.rmSync(d, { recursive: true, force: true });
});

// Lays out an install of the skill at version `own` and returns the path of its copy of latest.cjs.
//   claude: <plugins>/cache/mco/vera/<own>/ with .claude-plugin/plugin.json, as Claude Code keeps it
//   codex:  <codex home>/plugins/cache/mco/vera/<own>/ with .codex-marketplace-install.json too, as Codex keeps it
//   skills: a bare skill folder, as `npx skills add` copies it
function install(kind, own) {
  const top = tmp(`latest-${kind}-`);
  const pluginRoot = kind === "claude" ? path.join(top, "plugins", "cache", "mco", "vera", own)
    : kind === "codex" ? path.join(top, ".codex", "plugins", "cache", "mco", "vera", own) : null;
  const skill = pluginRoot ? path.join(pluginRoot, "skills", "hub") : path.join(top, "skills", "hub");
  fs.mkdirSync(path.join(skill, "scripts"), { recursive: true });
  fs.writeFileSync(path.join(skill, "VERSION"), `${own}\n`);
  fs.copyFileSync(SCRIPT, path.join(skill, "scripts", "latest.cjs"));
  if (pluginRoot) {
    fs.mkdirSync(path.join(pluginRoot, ".claude-plugin"));
    fs.writeFileSync(path.join(pluginRoot, ".claude-plugin", "plugin.json"), JSON.stringify({ name: "vera", version: own }));
  }
  if (kind === "codex") fs.writeFileSync(path.join(pluginRoot, ".codex-marketplace-install.json"), JSON.stringify({ source_type: "git" }));
  return path.join(skill, "scripts", "latest.cjs");
}

// Runs a copy of the script against the test server; resolves with its exit code, output, and how long it took.
function run(script, urlPath, env = {}) {
  const t0 = Date.now();
  return new Promise(resolve => {
    execFile(process.execPath, [script], {
      encoding: "utf8", timeout: 20000,
      env: { PATH: process.env.PATH, VERA_LATEST_URL: base + urlPath, ...env },
    }, (err, stdout, stderr) => resolve({ code: err ? err.code : 0, out: stdout, err: stderr, ms: Date.now() - t0 }));
  });
}

const UPDATE = /^update: Vera 0\.12\.0 is out; this hub runs 0\.11\.0\. Update with: (.+)\n$/;

test("a newer version on main: one update line with Claude Code's commands for a Claude Code install", async () => {
  const r = await run(install("claude", "0.11.0"), "/v/0.12.0");
  assert.strictEqual(r.code, 0);
  assert.match(r.out, UPDATE);
  assert.strictEqual(r.out.match(UPDATE)[1], "claude plugin marketplace update mco && claude plugin update vera@mco");
  assert.strictEqual(r.err, "");
});

test("a newer version on main: Codex's commands for a Codex install", async () => {
  const r = await run(install("codex", "0.11.0"), "/v/0.12.0");
  assert.strictEqual(r.code, 0);
  assert.strictEqual(r.out.match(UPDATE)[1], "codex plugin marketplace upgrade mco && codex plugin add vera@mco");
});

test("a newer version on main: the skills CLI's command for a bare skill folder", async () => {
  const r = await run(install("skills", "0.11.0"), "/v/0.12.0");
  assert.strictEqual(r.code, 0);
  assert.strictEqual(r.out.match(UPDATE)[1], "npx skills update hub");
});

test("a Codex install under any CODEX_HOME is told by Codex's install record alone", async () => {
  const script = install("codex", "0.11.0");
  const pluginRoot = path.join(path.dirname(script), "..", "..", "..");
  const moved = path.join(tmp("latest-codexhome-"), "home", "plugins", "cache", "mco", "vera", "0.11.0");
  fs.mkdirSync(path.dirname(moved), { recursive: true });
  fs.renameSync(pluginRoot, moved);
  const r = await run(path.join(moved, "skills", "hub", "scripts", "latest.cjs"), "/v/0.12.0");
  assert.strictEqual(r.out.match(UPDATE)[1], "codex plugin marketplace upgrade mco && codex plugin add vera@mco");
});

test("a timeout past what a timer holds is capped, with nothing on stderr", async () => {
  const r = await run(install("claude", "0.11.0"), "/v/0.12.0", { VERA_UPDATE_TIMEOUT_MS: "99999999999" });
  assert.match(r.out, UPDATE);
  assert.strictEqual(r.err, "");
});

test("versions compare as numbers, not as text", async () => {
  const r = await run(install("claude", "0.9.3"), "/v/0.10.0");
  assert.match(r.out, /^update: Vera 0\.10\.0 is out; this hub runs 0\.9\.3\. /);
});

test("the same version, or an older one on main, prints nothing", async () => {
  const script = install("claude", "0.11.0");
  for (const v of ["0.11.0", "0.10.9", "0.2.0"]) {
    const r = await run(script, `/v/${v}`);
    assert.strictEqual(r.code, 0, v);
    assert.strictEqual(r.out, "", v);
  }
});

test("a lookup that fails or answers no version prints nothing and exits 0", async () => {
  const script = install("claude", "0.11.0");
  for (const p of ["/404", "/bad", "/v/not-a-version", "/500", "/moved", "/huge"]) {
    const r = await run(script, p);
    assert.strictEqual(r.code, 0, p);
    assert.strictEqual(r.out, "", p);
    assert.strictEqual(r.err, "", p);
  }
  const refused = await new Promise(resolve => execFile(process.execPath, [script], {
    encoding: "utf8", env: { PATH: process.env.PATH, VERA_LATEST_URL: "http://127.0.0.1:1/x.json" },
  }, (err, stdout) => resolve({ code: err ? err.code : 0, out: stdout })));
  assert.deepStrictEqual(refused, { code: 0, out: "" });
});

test("a server that never answers is given up on at the timeout, with nothing printed", async () => {
  const r = await run(install("claude", "0.11.0"), "/hang", { VERA_UPDATE_TIMEOUT_MS: "500" });
  assert.strictEqual(r.code, 0);
  assert.strictEqual(r.out, "");
  assert.ok(r.ms < 5000, `took ${r.ms} ms`);
});

test("a skill whose own version cannot be read prints nothing and makes no request", async () => {
  const script = install("skills", "0.11.0");
  const own = path.join(path.dirname(script), "..", "VERSION");
  for (const body of [null, "", "next\n"]) {
    if (body === null) fs.rmSync(own, { force: true }); else fs.writeFileSync(own, body);
    const seen = requests;
    const r = await run(script, "/v/0.12.0");
    assert.deepStrictEqual([r.code, r.out, requests], [0, "", seen], String(body));
  }
});

test("VERA_UPDATE_CHECK=0 skips the lookup: no request, nothing printed", async () => {
  const seen = requests;
  const r = await run(install("claude", "0.11.0"), "/v/0.12.0", { VERA_UPDATE_CHECK: "0" });
  assert.deepStrictEqual([r.code, r.out, requests], [0, "", seen]);
});

test("by default it reads plugin.json on main, the file installs read", () => {
  const text = fs.readFileSync(SCRIPT, "utf8");
  assert.ok(text.includes('"https://raw.githubusercontent.com/marpple/vera/main/.claude-plugin/plugin.json"'));
});

test("Canary uses its own lookup and names the preview in both clients' update notices", async () => {
  for (const kind of ["claude", "codex"]) {
    const script = install(kind, "0.11.0");
    fs.copyFileSync(path.join(ROOT, "canary/skills/hub/scripts/latest.cjs"), script);
    const r = await run(script, "/v/0.13.0", { VERA_CANARY_LATEST_URL: base + "/v/0.12.0" });
    assert.strictEqual(r.code, 0);
    const command = kind === "claude" ? "claude plugin marketplace update mco && claude plugin update vera-canary@mco"
      : "codex plugin marketplace upgrade mco && codex plugin add vera-canary@mco";
    assert.strictEqual(r.out, `update: Vera Canary 0.12.0 is out; this hub runs 0.11.0. Update with: ${command}\n`);
  }
});
