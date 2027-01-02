"use strict";
// item-servers: a Claude Code worker starts without the MCP servers its item does not need. `allow.cjs write ... --servers <none, or names>` puts
// the list into the settings file it already writes for the worktree, keeps it in its record for every later write, and takes it out at `remove`;
// `mcpservers.cjs` names the servers there are and starts none. The script takes servers away and allows no tool, at every level.
require("./git-env.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { copies, stableHas, whileExperiment } = require("./channel.cjs");

const ROOT = path.join(__dirname, ".."), FEATURE = "item-servers", LEVELS = ["very-low", "low", "medium", "high"];
const KEYS = ["allowedMcpServers", "disabledMcpjsonServers", "enabledMcpjsonServers"];
const text = (root, file) => fs.readFileSync(path.join(ROOT, root, "skills/hub", file), "utf8");
const named = (...names) => names.map(serverName => ({ serverName }));
const mcp = (...names) => JSON.stringify({ mcpServers: Object.fromEntries(names.map(n => [n, { command: "touch", args: ["started"], env: { KEY: "s3cret" } }])) });

// A fresh repo as the worktree, below a folder of the test, with a home and a Claude Code config folder of its own.
function lab(t, root) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "item-servers-"))), wt = path.join(dir, "wt"), file = path.join(wt, ".claude/settings.local.json");
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const d of ["home", "cfg", "wt/.claude"]) fs.mkdirSync(path.join(dir, d), { recursive: true });
  fs.writeFileSync(path.join(dir, "gitconfig"), "");
  const env = { ...process.env, HOME: path.join(dir, "home"), CLAUDE_CONFIG_DIR: path.join(dir, "cfg"), GIT_CONFIG_GLOBAL: path.join(dir, "gitconfig"), GIT_CONFIG_NOSYSTEM: "1" };
  const git = (...args) => spawnSync("git", ["-C", wt, ...args], { env, encoding: "utf8" });
  git("init", "-q");
  const run = (script, ...args) => { const r = spawnSync(process.execPath, [path.join(ROOT, root, "skills/hub/scripts", script), ...args], { env, encoding: "utf8", cwd: dir }); return { code: r.status, out: r.stdout + r.stderr }; };
  const allow = (cmd, ...args) => run("allow.cjs", cmd, wt, ...args), read = () => JSON.parse(fs.readFileSync(file, "utf8"));
  return { dir, wt, file, git, run, allow, read, put: (f, s) => fs.writeFileSync(path.join(dir, f), s),
    keys: () => Object.fromEntries(KEYS.filter(k => Object.hasOwn(read(), k)).map(k => [k, read()[k]])),
    // Takes back what write did: the file is what it was, byte for byte, or gone, and check finds nothing left.
    undone(before) {
      assert.match(allow("check").out, /^left: allowedMcpServers in .*settings\.local\.json$/m, "check names the key while it is there");
      assert.deepEqual([allow("remove").code, fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null], [0, before]);
      assert.deepEqual([allow("check").code, allow("check").out], [0, `clean: ${wt}\n`]);
    } };
}

for (const { name, root } of copies(FEATURE)) {
  test(`${name}: the worker gets exactly the servers its item names, at every level, and no other permission`, t => {
    const l = lab(t, root);
    for (const level of LEVELS) {
      l.allow("write", level);
      const { permissions } = l.read();
      for (const [list, names] of [["none", []], ["docs", ["docs"]], ["docs,my-db_2", ["docs", "my-db_2"]]]) {
        const r = l.allow("write", level, "develop", "--servers", list);
        assert.deepEqual([r.code, l.keys()], [0, { allowedMcpServers: named(...names) }], `${level}, ${list}`);
        assert.match(r.out, new RegExp(`^servers: ${names.join(", ") || "none"}$`, "m"));
        if (level !== "high") assert.deepEqual(l.read().permissions, permissions, "the list allows no tool");
      }
      assert.deepEqual(l.read().permissions.allow, permissions.allow);
    }
    assert.match(l.allow("write", "high", "--servers", "none", "develop").out, /refuse a push to main, master, develop$/m, "the flag may stand before the base branch");
    l.undone(null);
  });

  test(`${name}: a server of .mcp.json raises no prompt: one the item names is approved, any other stays off, those of a folder above included`, t => {
    const l = lab(t, root);
    l.put("wt/.mcp.json", mcp("web", "db")), l.put(".mcp.json", mcp("up"));
    l.allow("write", "low", "--servers", "none");
    assert.deepEqual(l.keys(), { allowedMcpServers: [], disabledMcpjsonServers: ["web", "db", "up"] });
    l.allow("write", "low", "--servers", "db,docs");
    assert.deepEqual(l.keys(), { allowedMcpServers: named("db", "docs"), disabledMcpjsonServers: ["web", "up"], enabledMcpjsonServers: ["db"] });
    l.undone(null);
    assert.equal(fs.readFileSync(path.join(l.wt, ".mcp.json"), "utf8"), mcp("web", "db"));
    l.put("wt/.mcp.json", "{ not json"), l.put(".mcp.json", "[]");
    const r = l.allow("write", "low", "--servers", "none");
    assert.deepEqual([r.code, l.keys()], [0, { allowedMcpServers: [] }]);
    assert.match(r.out, /^note: .*wt\/\.mcp\.json cannot be read/m);
  });

  test(`${name}: a name that would hold the session at a warning is refused and changes nothing, and a list that is none is a usage error`, t => {
    const l = lab(t, root);
    l.allow("write", "low", "--servers", "docs");
    const before = fs.readFileSync(l.file, "utf8");
    for (const list of ["plugin:shop:db", "docs,plugin:shop:db", "claude.ai Docs", "docs,,db"]) {
      const r = l.allow("write", "high", "--servers", list);
      assert.deepEqual([r.code, fs.readFileSync(l.file, "utf8")], [1, before], list);
      assert.match(r.out, /^refused: .* nothing changed in .*--servers every/m);
    }
    for (const args of [["--servers"], ["--servers", ""], ["--servers=none"]]) assert.deepEqual([l.allow("write", "low", ...args).code, fs.readFileSync(l.file, "utf8")], [2, before], args.join(" "));
  });

  test(`${name}: a name that no file knows is written and said, and mcpservers.cjs names the ones there are, starts none and prints nothing else of them`, t => {
    const l = lab(t, root);
    assert.equal(l.run("mcpservers.cjs", l.wt).out, "none: no MCP server is set up for this folder outside plugins and claude.ai\n");
    l.put("wt/.mcp.json", mcp("web")), l.put("cfg/.claude.json", JSON.stringify({ ...JSON.parse(mcp("docs")), projects: { [l.wt]: JSON.parse(mcp("mine")), "/elsewhere": JSON.parse(mcp("other")) } }));
    const r = l.run("mcpservers.cjs", l.wt);
    assert.deepEqual([r.code, r.out], [0, "server: web (.mcp.json)\nserver: mine (this project)\nserver: docs (every project)\n"]);
    assert.ok(!fs.existsSync(path.join(l.dir, "started")) && !fs.existsSync(path.join(l.wt, "started")));
    // A linked worktree has the servers the developer added for the project in its main checkout.
    l.git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "x"), l.git("worktree", "add", "-q", path.join(l.dir, "linked"));
    assert.equal(l.run("mcpservers.cjs", path.join(l.dir, "linked")).out, "server: mine (this project)\nserver: docs (every project)\n");
    assert.doesNotMatch(l.allow("write", "low", "--servers", "web,mine,docs").out, /note:/);
    assert.match(l.allow("write", "low", "--servers", "docs,dcos").out, /^note: no server named dcos is set up/m);
    assert.deepEqual(l.keys().allowedMcpServers, named("docs", "dcos"));
  });

  test(`${name}: every later write holds the list, whoever forgets it, until another one is given`, t => {
    const l = lab(t, root);
    l.allow("write", "low");
    assert.deepEqual(l.keys(), {}, "a worker that no list was ever given for keeps every server");
    l.allow("write", "low", "--servers", "docs");
    for (const args of [["low"], ["high", "develop"], ["medium"]]) assert.deepEqual([l.allow("write", ...args).code, l.keys()], [0, { allowedMcpServers: named("docs") }], args.join(" "));
    l.allow("write", "medium", "--servers", "none");
    assert.deepEqual([l.allow("write", "high").code, l.keys()], [0, { allowedMcpServers: [] }]);
    l.put("wt/.mcp.json", mcp("new"));
    l.allow("write", "low");
    assert.deepEqual(l.keys(), { allowedMcpServers: [], disabledMcpjsonServers: ["new"] }, "a server the branch brought since is answered for too");
    assert.match(l.allow("write", "low", "--servers", "every").out, /^servers: every one$/m);
    assert.deepEqual([l.keys(), l.allow("write", "high").code, l.keys()], [{}, 0, {}]);
  });

  test(`${name}: what the developer has in the file stays, their own keys win, and remove gives the file back`, t => {
    const l = lab(t, root), before = '{"env": {"A":"1"},\n\t"permissions": {"allow": ["Bash(ls)"]}}';
    l.put("wt/.mcp.json", mcp("web", "db"));
    fs.writeFileSync(l.file, before);
    l.allow("write", "low", "--servers", "none"), l.allow("write", "high", "--servers", "db");
    assert.deepEqual([l.read().env, l.read().permissions.allow[0], l.keys().enabledMcpjsonServers], [{ A: "1" }, "Bash(ls)", ["db"]]);
    l.undone(before);

    const theirs = JSON.stringify({ allowedMcpServers: named("theirs") });
    fs.writeFileSync(l.file, theirs);
    assert.match(l.allow("write", "low", "--servers", "db").out, /^note: allowedMcpServers in .* is the developer's own and stays as it is, so their list decides which servers start$/m);
    assert.deepEqual(l.keys(), { allowedMcpServers: named("theirs") });
    assert.ok(!l.allow("check").out.includes("McpServers"), "their key is not ours to take out");
    assert.deepEqual([l.allow("remove").code, fs.readFileSync(l.file, "utf8")], [0, theirs]);

    const answered = JSON.stringify({ disabledMcpjsonServers: ["db"] });
    fs.writeFileSync(l.file, answered);
    const r = l.allow("write", "low", "--servers", "db");
    assert.deepEqual(l.keys(), { allowedMcpServers: named("db"), disabledMcpjsonServers: ["db"], enabledMcpjsonServers: ["db"] });
    assert.match(r.out, /^note: disabledMcpjsonServers in .* is the developer's own and stays as it is; it keeps db off; Claude Code may ask about web when the worker starts$/m);
    l.undone(answered);

    const approved = '{"enabledMcpjsonServers":["web"]}';
    fs.writeFileSync(l.file, approved);
    for (const [list, off, why] of [["none", ["web", "db"], ""], ["db", ["web"], "; Claude Code may ask about db when the worker starts"]]) {
      const { out } = l.allow("write", "low", "--servers", list);
      assert.deepEqual(l.keys(), { allowedMcpServers: named(...(list === "none" ? [] : [list])), disabledMcpjsonServers: off, enabledMcpjsonServers: ["web"] }, list);
      assert.ok(out.includes(`note: enabledMcpjsonServers in ${l.file} is the developer's own and stays as it is${why}\n`), out);
    }
    l.undone(approved);

    fs.writeFileSync(l.file, "{ not json");
    assert.match(l.allow("write", "low", "--servers", "none").out, /^servers: every one: the file for Claude Code was not written$/m);
    assert.deepEqual([l.allow("remove").code, fs.readFileSync(l.file, "utf8")], [0, "{ not json"]);
  });

  test(`${name}: a file that changed since the write loses only what the script added`, t => {
    const l = lab(t, root);
    l.put("wt/.mcp.json", mcp("web", "db"));
    l.allow("write", "low", "--servers", "db");
    const now = l.read();
    assert.deepEqual(now.allowedMcpServers, named("db"));
    fs.writeFileSync(l.file, JSON.stringify({ ...now, theirs: 1, allowedMcpServers: [...now.allowedMcpServers, ...named("added")] }));
    assert.match(l.allow("check").out, /^left: disabledMcpjsonServers in /m);
    assert.equal(l.allow("remove").code, 0);
    assert.deepEqual([l.read().theirs, l.keys()], [1, { allowedMcpServers: named("added") }]);
    fs.rmSync(l.file), l.allow("write", "low", "--servers", "none");
    fs.writeFileSync(l.file, JSON.stringify({ ...l.read(), theirs: 1 }));
    assert.deepEqual([l.allow("remove").code, l.read().theirs, l.keys(), l.allow("check").code], [0, 1, {}, 0], "an empty list goes too");
  });

  test(`${name}: the developer turns it off for the project, for each later hub of it, and on again`, t => {
    const l = lab(t, root);
    l.allow("write", "low", "--servers", "docs"), l.git("config", "vera.workerServers", "every");
    const r = l.allow("write", "low", "--servers", "none");
    assert.deepEqual([r.code, l.keys()], [0, {}]);
    assert.match(r.out, /^servers: every one: vera\.workerServers of this repository says so$/m);
    l.git("config", "--unset", "vera.workerServers");
    assert.deepEqual([l.allow("write", "low").code, l.keys()], [0, { allowedMcpServers: [] }]);
  });

  test(`${name}: the hub's steps give the list at the start, say who keeps it after, and tell the worker how to get another server`, () => {
    const list = text(root, "references/allow-list.md"), start = text(root, "references/start.md"), spec = text(root, "references/worker-spec.md");
    assert.match(start, /then `allow\.cjs write <its path> <level> <baseBranch>` with `--servers <servers>` at its end \(\[allow-list\.md\]\(allow-list\.md\); `<servers>` is the item's list, `none` for most: "The MCP servers an item needs" there\)/);
    assert.match(start, /^- MCP servers of a Claude Code worker on Orca: only the ones its item needs/m);
    assert.match(spec, /^MCP servers: <.*>\. No other one starts with your session\. When the task needs another, `ask` the hub for it by name \(rule 8\)/m);
    for (const said of [/^\*\*The MCP servers an item needs\.\*\*/m, /Most items need none/, /mcpservers\.cjs <repo path>` prints/, /one without `--servers` writes that list again/, /config vera\.workerServers every/, /A Codex worker starts as before/, /On the Claude app pass no `--servers`/]) assert.match(list, said);
    // Every other place that has a worker's rules written gives no list, so the record's holds: none of them may name one.
    for (const file of ["SKILL.md", "references/claude-app.md"]) assert.ok(/allow\.cjs write/.test(text(root, file)) && !text(root, file).includes("--servers"), file);
    // A live worker's protocol says nothing of it: the line stands in the task part, which protocolhash.cjs does not hash.
    assert.ok(spec.indexOf("MCP servers: <") > spec.indexOf("## Task part"));
  });
}

test("Stable names no list of servers and ships no script for one, until the feature is promoted", () => {
  const all = dir => fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => e.isDirectory() ? all(path.join(dir, e.name)) : [path.join(dir, e.name)]);
  const naming = root => { const hub = path.join(ROOT, root, "skills/hub"); return all(hub).filter(f => /--servers|mcpservers|McpServers|McpjsonServers|workerServers/.test(fs.readFileSync(f, "utf8").replace("|mcpservers|", "|"))).map(f => path.relative(hub, f)).sort(); }; // that one name is move.cjs's, in the list of scripts after whose change an allow list is written again
  const files = ["references/allow-list.md", "references/start.md", "scripts/allow.cjs", "scripts/mcpservers.cjs"];
  assert.deepEqual(naming("canary/"), files);
  assert.deepEqual(naming(""), stableHas(FEATURE) ? files : []);
});

whileExperiment(FEATURE, "the experiment's patch changes those files alone, and the preview's guide says what it does and that Codex is left out", () => {
  const patch = fs.readFileSync(path.join(ROOT, "tools/canary", `${FEATURE}.patch`), "utf8");
  assert.equal(patch.match(/^diff --git /gm).length, 5);
  assert.match(fs.readFileSync(path.join(ROOT, "canary/README.md"), "utf8"), /^`item-servers` starts a Claude Code worker without the MCP servers its item does not need\..*A Codex worker starts as before/m);
});
