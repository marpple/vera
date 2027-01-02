"use strict";
// Keeps true, in both channels: at `high` a shell line that no rule can approve does not wait at Claude Code's permission
// prompt. noprompt.cjs, run by the plugin's hook, refuses it in an open hub, its subagents and its workers, with the way to
// write it again. Everywhere else, and for what the developer asked to be asked about, it prints nothing and exits 0.
require("./git-env.cjs");
const { test, describe, after } = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFile, execFileSync, spawnSync } = require("node:child_process");

const ROOT = path.join(__dirname, ".."), RUN = "run_0123456789ab";
const CHANNELS = [["Stable", "", "vera-hubs"], ["Canary", "canary/", "vera-canary-hubs"]];
const dirs = [];
after(() => { for (const d of dirs) fs.rmSync(d, { recursive: true, force: true }); });
const tmp = name => { const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), name))); dirs.push(d); return d; };
const git = (dir, ...args) => execFileSync("git", ["-C", dir, "-c", "user.name=t", "-c", "user.email=t@example.com", ...args], { encoding: "utf8" });
const put = (file, text) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); };
const ask = (file, ...rules) => put(file, JSON.stringify({ permissions: { ask: rules } }));

// A line Claude Code cannot check: a loop over an expansion only zsh knows. Nothing here runs it.
const LINE = "for x in ${(f)P}; do kill -0 $x; done";

// The two lines of #892, as they stand there. They are the script's input and nothing runs them either.
const REPORTED = ["P=$(ps -ax -o pid=,command= | grep '[n]o-such-program' | awk '{print $1}'); for x in ${(f)P}; do kill -0 $x; done; echo done",
  `t() { for s in "zsh -f" bash; do $=s -c "cd . && $1; echo b"; done; }; t 'rm -f no-such-file-here'; t 'echo "rm -r a; echo x . y"'`];
const says = command => ({ tool_input: { command } });

// A repo with an open hub at high in its own folder, a worker's worktree, a home without settings, and an `orca` that names
// the Run of the calling terminal. `fire` starts the script as the hook does, in the hub's session unless told otherwise. The two
// checkouts stand below the folders of `under`.
function lab(prefix, list, under = "") {
  const at = tmp("noprompt-"), l = { repo: path.join(at, under, "repo"), hub: path.join(at, "hub"), home: path.join(at, "home"), worker: path.join(at, under, "worker"), bin: path.join(at, "bin") };
  for (const d of [l.repo, l.home, l.bin]) fs.mkdirSync(d, { recursive: true });
  for (const args of [["init", "-q"], ["commit", "-q", "--allow-empty", "-m", "first"], ["worktree", "add", "-q", "-b", "work", l.worker]]) git(l.repo, ...args);
  l.state = (fields = {}) => put(path.join(l.hub, "state.js"), `window.HUB_STATE = ${JSON.stringify({ v: 2, hubWorktree: l.repo, autonomy: "high", runId: RUN, closed: false, ...fields }, null, 2)};\n`);
  l.record = (level, dir = l.worker) => put(path.join(git(dir, "rev-parse", "--absolute-git-dir").trim(), "vera-hub-allow.json"), JSON.stringify({ level }));
  l.orca = script => { put(path.join(l.bin, "orca"), `#!/bin/sh\n${script}\n`); fs.chmodSync(path.join(l.bin, "orca"), 0o755); };
  l.run = id => l.orca(`[ "$1 $2 $3" = "orchestration run-current --json" ] && printf '%s' '${JSON.stringify({ ok: true, result: { runId: id } })}'`);
  l.state(); l.record("high"); l.run(RUN);
  put(path.join(l.repo, ".git", list), l.hub + "\n");
  l.fire = (over = {}, { dir = l.repo, home = l.home, late = 0, stdin, script = path.join(ROOT, prefix, "skills/hub/scripts/noprompt.cjs"), PATH = `${l.bin}${path.delimiter}${process.env.PATH}` } = {}) => {
    const input = { session_id: "s1", cwd: dir, permission_mode: "bypassPermissions", hook_event_name: "PermissionRequest", tool_name: "Bash", tool_input: { command: LINE }, permission_suggestions: [], ...over };
    const env = { ...process.env, HOME: home, CLAUDE_CONFIG_DIR: "", CLAUDE_PROJECT_DIR: dir, PATH };
    return new Promise(done => {
      const child = execFile(process.execPath, [script], { cwd: os.tmpdir(), env, timeout: 28000 }, (e, stdout, stderr) => done({ status: e ? e.code : 0, stdout, stderr }));
      child.stdin.on("error", () => {}); // it may end before it reads
      setTimeout(() => child.stdin.end(stdin ?? JSON.stringify(input)), late);
    });
  };
  l.refused = async (what, ...how) => {
    const res = await l.fire(...how), out = res.stdout && JSON.parse(res.stdout);
    assert.strictEqual(out && out.hookSpecificOutput.decision.behavior, "deny", `${what}: not refused`);
    assert.deepStrictEqual([res.status, res.stderr, Object.keys(out), Object.keys(out.hookSpecificOutput)], [0, "", ["hookSpecificOutput"], ["hookEventName", "decision"]], what);
    return out.hookSpecificOutput.decision.message;
  };
  l.silent = async (what, ...how) => assert.deepStrictEqual(await l.fire(...how), { status: 0, stdout: "", stderr: "" }, `${what}: not left as it is`);
  // Each case [rule, line, more] on its own, with a home folder whose settings hold the rule: the cases whose answer is not the wanted one.
  l.wrong = async (wanted, cases) => {
    const wrong = [], one = async ([rule, line, more], i) => {
      const home = path.join(l.home, wanted + i), over = typeof more === "function" ? more(home) : more;
      ask(path.join(home, ".claude", "settings.json"), rule); if (over?.cwd) fs.mkdirSync(over.cwd, { recursive: true });
      const { stdout, status } = await l.fire({ ...says(line), ...over }, { home });
      if (status !== 0 || (stdout ? "refused" : "asks") !== wanted) wrong.push(`${rule} | ${line.replace(LINE, "")} | ${over?.cwd ? path.relative(l.repo, over.cwd) : ""}`);
    };
    for (let i = 0; i < cases.length; i += 6) await Promise.all(cases.slice(i, i + 6).map((c, k) => one(c, i + k)));
    return wrong;
  };
  return l;
}

// Each test waits on processes most of the time, so they run beside each other.
for (const [channel, prefix, list] of CHANNELS) describe(channel, { concurrency: true }, () => {
  const doc = name => fs.readFileSync(path.join(ROOT, prefix, "skills/hub", name), "utf8");

  test(`${channel}: at high the line is refused in the hub, in its subagent and in its worker, with the way to write it again`, async () => {
    const l = lab(prefix, list), sub = { agent_id: "a1", agent_type: "general-purpose" };
    const said = await l.refused("the hub");
    assert.strictEqual(await l.refused("a subagent of the hub", sub), said);
    // The shell's folder moves with a `cd`, the session's own does not: the hub works in its hub folder, outside the repo.
    await l.refused("the hub after a cd", { cwd: l.hub });
    await l.refused("a client that sends its input late", {}, { late: 300 });
    l.run(null); // a worker's terminal holds no Run
    for (const permission_mode of ["bypassPermissions", "default", "acceptEdits"]) await l.refused(`a worker in ${permission_mode}`, { permission_mode }, { dir: l.worker });
    await l.refused("a subagent of a worker", sub, { dir: l.worker });
    const moved = l.worker + "-renamed";
    git(l.repo, "worktree", "move", l.worker, moved);
    await l.refused("a worker whose worktree was renamed", {}, { dir: moved });
    for (const part of [/^Vera hub: /, /nobody is there to answer/, /Do not send the line again as it is/, /one simple command a call/, /script file that you write with your file tool/, /A removal, by `rm` or in any other way, goes into no script, and neither does a push, a merge or any command that a deny or an ask rule names\./,
      /each path written out/, /leave it undone/, /stop list/, /Never change a permission mode/, /"Precedence"[^\n]*rule 13/]) assert.match(said, part);
  });

  test(`${channel}: every other session, level, mode and tool is left as it is`, async () => {
    const l = lab(prefix, list), worker = { dir: l.worker };
    for (const autonomy of ["medium", "low", "very-low", undefined]) { l.state({ autonomy }); await l.silent(`a hub at ${autonomy}`); await l.silent(`a worker of a hub at ${autonomy}`, {}, worker); }
    l.state({ closed: true }); await l.silent("a closed hub"); await l.silent("a worker of a closed hub", {}, worker);
    l.state();
    for (const permission_mode of ["default", "acceptEdits", "auto", "plan", undefined]) await l.silent(`the hub in ${permission_mode}`, { permission_mode });
    for (const permission_mode of ["auto", "plan"]) await l.silent(`a worker in ${permission_mode}`, { permission_mode }, worker);
    for (const tool_name of ["Edit", "Write", "WebFetch", "mcp__x__y", "AskUserQuestion"]) await l.silent(tool_name, { tool_name });
    await l.silent("another event", { hook_event_name: "PreToolUse" });
    await l.silent("Codex, which reads the same hooks.json", { turn_id: "t1" });
    const other = tmp("noprompt-other-"), third = l.worker + "-third";
    git(other, "init", "-q"); git(l.repo, "worktree", "add", "-q", "-b", "third", third);
    for (const [what, dir] of [["another repo", other], ["no repo", l.home], ["another folder of the repo", third]]) await l.silent(what, {}, { dir });
    l.record("medium"); l.run(null); await l.silent("a worker below high", {}, worker);
    for (const id of ["run_ba9876543210", null]) { l.run(id); await l.silent(`a session with the Run ${id} in the hub's folder`); }
  });

  test(`${channel}: what the developer asked to be asked about still asks`, async () => {
    const l = lab(prefix, list), main = path.join(l.repo, ".claude", "settings.json"), worker = { dir: l.worker };
    // An ask rule and a hook of theirs that asks leave the field out, an ordinary command fills it: only a line no rule can approve has it empty.
    for (const permission_suggestions of [undefined, [{ type: "addRules" }]]) await l.silent(JSON.stringify(permission_suggestions), { permission_suggestions });
    for (const file of [main, path.join(l.repo, ".claude", "settings.local.json"), path.join(l.home, ".claude", "settings.json")]) {
      ask(file, "Bash(kill *)");
      await l.silent(`an ask rule in ${file}`); await l.silent(`a worker, an ask rule in ${file}`, {}, worker);
      fs.rmSync(file);
    }
    for (const rule of ["Bash", "Bash(kill:*)", "Bash(*kill*)", "*"]) { ask(main, rule); await l.silent(rule); }
    const write = { tool_input: { command: LINE + " > deploy/a.pem" } }, app = path.join(l.repo, "app");
    for (const rule of ["Edit(deploy/**)", "Edit(deploy/[ab].pem)", "Edit(deploy/{a,b}.pem)", "Edit(deploy/?.pem)", `Edit(/${l.repo}/deploy/**)`]) { ask(main, rule); await l.silent(`${rule} and a line that names the file`, write); }
    ask(main, "Edit(deploy/keys/**)"); await l.refused("a rule for another file", write); await l.silent("an rm of a folder above the file", { tool_input: { command: LINE + "; rm -r deploy" } });
    fs.rmSync(main);
    for (const file of ["settings.json", "settings.local.json"].map(name => path.join(app, ".claude", name))) {
      ask(file, "Bash(kill *)"); await l.silent(`a session that started beside ${file}`, {}, { dir: app }); await l.silent(`a shell beside ${file}`, { cwd: app });
      fs.rmSync(file); await l.refused("a session in a folder of the repo", {}, { dir: app });
    }
    ask(main, "Bash(git push *)", "WebFetch"); await l.refused("rules for other commands and tools");
    put(main, "{ not json"); await l.silent("settings that cannot be read");
  });

  test(`${channel}: a rule that cannot name the line keeps no prompt, whatever the path of the repo holds`, async () => {
    for (const [under, ...rules] of [["src", "Edit(src/**)", "Edit(/src/**)"], ["apps", "Edit(app/**)"], ["fetcher", "Read(//etc/**)"], ["work/ssh", "Read(~/ssh/**)"],
      ["", "Bash(git push *)", "Edit(.env*)", "Read(~/.ssh/**)", "Edit(**/*.{pem,key})", "Edit(migrations/[0-9]*.sql)", "Edit(deploy/?.pem)"]]) {
      const l = lab(prefix, list, under);
      for (const rule of rules) { ask(path.join(l.home, ".claude", "settings.json"), rule); for (const line of REPORTED) for (const dir of [l.repo, l.worker]) await l.refused(`${rule}, a checkout under ${under}/: ${line}`, says(line), { dir }); }
    }
    // A test, a status, a quoted sign and a pattern that fits no name of the rule name nothing either.
    const l = lab(prefix, list, "src"), rules = ["Edit(src/**)", "Edit(deploy/[ab].pem)", "Read(~/.ssh/**)"];
    assert.deepStrictEqual(await l.wrong("refused", rules.flatMap(rule => ['; [ -n "$x" ] && echo $?', "; for f in *.js; do echo $f; done", "; grep 'a*b' c", ' > "$F"'].map(end => [rule, LINE + end]))), []);
    // Nor does a pattern of other names, a regular expression, arithmetic or the last branch of a case, with the rules many developers have.
    const other = ["; for f in *.js; do echo $f; done", "; cat tests/*.test.cjs", "; case $x in a) echo b;; *) echo c;; esac", "; case $x in *) echo c;; esac", "; echo $(( 2 * 3 ))", "; (( n = 2 * $x ))", "; sed 's/.*: //' a.txt", "; grep '.*foo' a.txt", "; jq '.[0].name' a.json", "; grep -E '\\.(js|ts)$' a.txt", '; v="$(jq -r ".[0].name" a.json)"', '; v="$(sed "s/.*: //" a.txt)"', "\n# what's listening\nlsof -i :3000 | sed 's/.*: //'", '; for y in ${(f)"$(sed "s/.*: //" a.txt)"}; do echo $y; done'],
      // A dot right before a pattern is no dot of a file name, quoted or not, and alone with the pattern it names nothing.
      dots = ["; ls .*", "; sed 's/ .*//' a.txt", "; grep '.*' a.txt", "; jq '.[0]' a.json"], any = ["; sed 's/\\.[a-z]*$//' a.txt", "; for f in *; do echo $f; done", "; for f in src/*; do echo $f; done", "; ls */"];
    assert.deepStrictEqual(await l.wrong("refused", [["Bash(git push *)", [...other, ...any]], ["Edit(.env*)", [...other, ...any]], ["Read(~/.ssh/**)", [...other, ...any]], ["Edit(**/*.{pem,key})", [...other, ...dots]], ...["Edit(.env*)", "Edit(.{env,npmrc})", "Edit(deploy/**)", "Edit(Makefile)"].map(rule => [rule, dots])].flatMap(([rule, ends]) => ends.map(end => [rule, LINE + end]))), []);
  });

  test(`${channel}: a rule that may name the line keeps the prompt, by the line, the shell's folder or an rm`, async () => {
    const l = lab(prefix, list, "src"), inside = name => ({ cwd: path.join(l.repo, name) }), beside = name => ({ cwd: path.join(path.dirname(l.hub), name) });
    fs.mkdirSync(path.join(l.repo, "deploy")); fs.symlinkSync(path.join(l.repo, "deploy"), path.join(l.repo, "link"));
    const cases = [
      // By the line.
      ["Bash(git push *)", "; git push origin a"], ["Edit(src/**)", " > src/a"], ["Edit(.env*)", " > .env.local"], ["Read(~/.ssh/**)", "; cat ~/.ssh/a"], ["Edit(it's/**)", ' > "it\'s/a"'], ["Edit(deploy/**)", " > Deploy/a"],
      ["Edit(**/*.{pem,key})", " > a.key"], ["Edit(**/*.{pem,key})", " > a.{crt,pem}"], ["Edit(**/*.pem)", " > a.{crt,pem}"], ["Edit(migrations/[0-9]*.sql)", " > migrations/01.sql"], ["Edit({a,{b,c}}/d)", " > c/d"], ["Edit([]a]b/**)", " > ab/c"],
      // By a word of the line that is a pattern of the shell.
      ["Edit(migrations/[0-9]*.sql)", "; for f in migrations/*; do echo x > $f; done"], ["Edit(migrations/[0-9]*.sql)", "; sed -i '' s/a/b/ migrations/*"], ["Edit(deploy/?.pem)", "; cat deploy/*"], ["Edit(**/*.{pem,key})", "; cat deploy/server.*"],
      ["Edit(deploy/a.pem)", "; cat dep*/[ab].pem"], ["Edit(deploy/a.pem)", "; cat $D*/?.pem"], ["Edit(deploy/a.pem)", '; $=s -c "cat deploy/*"'], ["Edit(a b/**)", '; cat "a b"*/c'], ["Edit(my dir/**)", '; cat "my d"*/c'],
      // A program reads a quoted pattern itself, and an apostrophe in a comment quotes nothing.
      ...['find . -name "server*" | xargs cat', 'find . -name "server*" -delete', "find . -name server\\* -exec cat {} +"].map(end => ["Edit(**/*.{pem,key})", "; " + end]), ["Edit(migrations/[0-9]*.sql)", "; git checkout -- 'migrations/*'"],
      ...["git add 'deploy/*'", "echo 'cat deploy/*' | bash", "bash -cx 'cat deploy/*'", "(cat deploy/*)", "# don't wait\ncat deploy/*\n# it's done"].map(end => ["Edit(deploy/?.pem)", "\n" + end]), ["Edit({a,b}{a,b}{a,b}{a,b}{a,b}{a,b}{a,b}/c)", ""], ["Edit(**/*.{pem,key})", "; find . -regex '.*\\.pem' -delete"],
      // The alternatives of zsh, and a command inside an expansion.
      ...["cat certs/${f}.*", "cat certs/(server|ca).*", "cat certs/$f.(pem|key)", "cat server.(crt|pem)", "echo > a.(pem|key)", "cat *.(pem|key)", 'for x in ${(f)"$(cat certs/server*)"}; do echo $x; done', 'for x in ${(f)"$(cat $D*)"}; do echo $x; done'].map(end => ["Edit(**/*.{pem,key})", "; " + end]),
      ["Edit(.{env,npmrc})", "; cat .(env|npmrc)"], ["Edit(migrations/[0-9]*.sql)", "; cat migrations/01.(sql|txt)"], ["Edit(deploy/keys.pem)", "; cat (deploy|conf)/ke(y|ys).(pem|crt)"], ["Edit(deploy/a.pem)", "; cat " + "(a|b)".repeat(7)],
      ["Edit(deploy/?.pem)", '; echo "${(@f)$(cat deploy/*)}"'], ["Edit(migrations/[0-9]*.sql)", '; echo ${(f)"$(cat migrations/*)"}'], ["Edit(deploy/?.pem)", "; echo ${(f)`cat deploy/*`}"],
      // By the folder the shell stands in, below the place the rule counts from or outside every such place.
      ["Edit(deploy/**)", " > a", inside("deploy")], ["Edit(deploy/**)", " > a", inside("link")], ["Edit(dep*/**)", " > a", inside("deploy")], ["Edit({dep,con}*/**)", " > a", inside("deploy")], ["Edit(migrations/[0-9]*.sql)", " > 01.sql", inside("migrations")],
      ["Edit(app[12]/deploy/[ab].pem)", " > a.pem", inside("app1/deploy")], ["Edit(it's/**)", " > a", inside("it's")], ["Edit(a  b/**)", " > a", inside("a  b")], ["Edit(한글/**)", " > a", inside("한글".normalize("NFD"))],
      [`Edit(/${l.repo}/**)`, ""], ["Edit(~/work/**)", " > a", home => ({ cwd: path.join(home, "work") })], ["Edit(secrets/**)", " > a", beside("secrets")], ["Edit(../hub/**)", " > a", beside("hub")], ["Edit(../hub/state.js)", " > state.js", beside("hub")],
      ["Edit(../repo/**)", " > a", inside(".")], ["Edit(../worker/**)", " > a", { cwd: l.worker }], ["Edit(../repo/deploy/**)", " > deploy/a.pem", inside(".")],
      ...["$OLDPWD", "$CLAUDE_PROJECT_DIR"].map(dir => [`Edit(/${l.repo}/deploy/**)`, `; cd "${dir}" && echo b > deploy/a`, beside("hub")]),
      // By an rm of one of the rule's folders.
      ["Edit([Ss]ecrets/[Kk]eys/**)", "; (rm -r Secrets)"], ["Edit(app[12]/deploy/[ab].pem)", "; rm -r app1/deploy"], ["Edit(deploy/keys/**)", "; rm -r dep*"],
      ...["; rm -r deploy", "; rm -r deploy&& echo a", "; rm -r deploy|cat", "; rm -r deploy&", "; rm -r deploy>a", "; (rm -r deploy)"].flatMap(end => [["Edit(deploy/keys/**)", end], ["Edit({conf,deploy}/keys/**)", end]])];
    assert.deepStrictEqual(await l.wrong("asks", cases.map(([rule, end, more]) => [rule, LINE + end, more])), []);
    // The settings of the folder the session started in count by themselves, where the shell stands elsewhere.
    ask(path.join(l.repo, "app", ".claude", "settings.json"), "Bash(kill *)");
    await l.silent("a session that started beside the rule, its shell in the hub folder", { cwd: l.hub }, { dir: path.join(l.repo, "app") });
  });

  test(`${channel}: an empty settings file holds no rule, and a long line is compared at once`, async () => {
    const l = lab(prefix, list), user = path.join(l.home, ".claude", "settings.json");
    for (const text of ["", "\n"]) { put(user, text); await l.refused(`settings of ${text.length} bytes`); }
    ask(user, "Bash(*foo*bar*baz*)"); await l.refused("a line of 6,000 characters", says(`${LINE}; echo ${"foobar".repeat(1000)}`));
    await l.silent("the rule and a line it matches", says(LINE + "; echo a foo bar baz"));
  });

  test(`${channel}: orca is asked once, however many hubs are open, and one that ignores the signal holds nothing up`, async () => {
    const l = lab(prefix, list), calls = path.join(l.home, "calls"), ended = path.join(l.home, "ended"), hubs = [1, 2, 3].map(n => l.hub + n);
    for (const hub of hubs) put(path.join(hub, "state.js"), fs.readFileSync(path.join(l.hub, "state.js"), "utf8").replace(RUN, "run_ba987654321" + hub.at(-1)));
    put(path.join(l.repo, ".git", list), [...hubs, l.hub].join("\n") + "\n");
    l.orca(`echo call >> "${calls}"; printf '%s' '${JSON.stringify({ result: { runId: RUN } })}'`);
    await l.refused("the last of four hubs"); assert.strictEqual(fs.readFileSync(calls, "utf8"), "call\n");
    l.orca(`trap '' TERM; sleep 6; echo ended > "${ended}"`);
    await l.silent("an orca that ignores the signal"); assert.ok(!fs.existsSync(ended), "the script waited for orca to end by itself");
  });

  test(`${channel}: what is missing, broken or slow prints nothing and exits 0, and nothing is written`, async () => {
    const l = lab(prefix, list), state = path.join(l.hub, "state.js"), at = path.join(l.repo, ".git", list), whole = fs.readFileSync(state, "utf8");
    const bytes = () => [state, at].map(f => fs.readFileSync(f, "utf8")).concat(fs.readdirSync(path.dirname(l.hub))), before = bytes();
    await l.refused("the hub"); assert.deepStrictEqual(bytes(), before);
    for (const stdin of ["", "{not json", "null", "[]", "42"]) await l.silent(`stdin ${stdin}`, {}, { stdin });
    for (const tool_input of [undefined, null, {}, { command: 42 }]) await l.silent(`a call with ${JSON.stringify(tool_input)}`, { tool_input });
    put(state, "window.HUB_STATE = { hubWorktree: "); await l.silent("a broken state.js");
    fs.rmSync(state); await l.silent("no state.js");
    put(state, whole); fs.rmSync(at); await l.silent("no list of hubs"); await l.silent("a worker, no list of hubs", {}, { dir: l.worker });
    put(at, l.hub + "\n"); put(path.join(git(l.worker, "rev-parse", "--absolute-git-dir").trim(), "vera-hub-allow.json"), "{ not json");
    l.run(null); await l.silent("a worker with a broken record", {}, { dir: l.worker });
    for (const [what, script] of [["fails", "exit 1"], ["prints no JSON", "echo no"], ["prints null", "echo null"], ["hangs", "exec sleep 30"]]) { l.orca(script); await l.silent(`an orca that ${what}`); }
    fs.rmSync(path.join(l.bin, "orca"));
    const bare = tmp("noprompt-bin-");
    fs.symlinkSync(execFileSync("/bin/sh", ["-c", "command -v git"], { encoding: "utf8" }).trim(), path.join(bare, "git"));
    await l.silent("no orca", {}, { PATH: bare });
    const alone = path.join(tmp("noprompt-alone-"), "noprompt.cjs");
    fs.copyFileSync(path.join(ROOT, prefix, "skills/hub/scripts/noprompt.cjs"), alone);
    l.run(RUN); await l.silent("a copy with no statefile.cjs beside it", {}, { script: alone });
  });

  test(`${channel}: the hook runs for the shell alone, and the texts say how to write a line and what the refusal is`, () => {
    const entries = JSON.parse(fs.readFileSync(path.join(ROOT, prefix, "hooks/hooks.json"), "utf8")).hooks.PermissionRequest;
    assert.deepStrictEqual(entries, [{ matcher: "Bash", hooks: [{ type: "command", command: 'node "${CLAUDE_PLUGIN_ROOT}/skills/hub/scripts/noprompt.cjs"', timeout: 30 }] }]);
    const spec = doc("references/worker-spec.md"), rule13 = spec.slice(spec.indexOf("\n13. AUTONOMY: "), spec.indexOf("\n14. ")), review = doc("references/review.md");
    for (const [name, text] of [["rule 13", rule13], ["the reviewer's brief", review.slice(review.indexOf("\n## Brief"), review.indexOf("\n## After the verdict"))]]) for (const part of [
      /\n *Send your shell commands in a form Claude Code can check[^\n]*one simple command a call/, /\n *Send your shell[^\n]*goes into a script file that you write with your file tool/, /\n *Send your shell[^\n]*A removal goes into no script, and neither does a push, a merge or any command that a deny or an ask rule names\./,
      /\n *Send your shell[^\n]*begins with `Vera hub:`[^\n]*once/]) assert.match(text, part, name);
    const allow = doc("references/allow-list.md"), part = allow.slice(allow.indexOf("\n**A prompt nobody answers.**"), allow.indexOf("\n**What a rule is compared with.**"));
    for (const said of [/approves nothing/, /not one of the refusals of \[SKILL\.md\]\(\.\.\/SKILL\.md\), "Precedence", or of protocol rule 13/, /\n- A worker[^\n]*every mode but auto and plan[^\n]*already allow/,
      /\n- Your own session[^\n]*only in `bypassPermissions` mode[^\n]*still waits/, /\n- In auto mode[^\n]*classifier/, /\n- What the developer asked to be asked about still asks[^\n]*The hook reads names and the patterns `\*`, `\?`, `\[ab\]`, `\{a,b\}` and `\(a\|b\)` where they stand in the line[^\n]*A file reached in any other way is not seen[^\n]*a variable[^\n]*the output of a command[^\n]*a folder above it[^\n]*begins with a dot[^\n]*`\*`, `\?` or `\[`[^\n]*a dot and one of them, quoted or not[^\n]*`ls \.\*`/, /\n- [^\n]*Claude app/, /\n- Not covered:[^\n]*floating terminal that was started outside the repo/, /\n- Not covered:[^\n]*managed preferences file/, /settings file that cannot be read/]) assert.match(part, said);
    assert.match(allow, /\n[^\n]*The hook of "A prompt nobody answers" below refuses two of these[^\n]*only outside the limits of that hook\.\n\nWhat still asks/);
    const orca = doc("references/dashboard.md"), prompts = orca.slice(orca.indexOf("\n## Worker permission prompts"), orca.indexOf("\n## Sentences"));
    assert.match(prompts, /Orca does not learn that Vera's hook refused a line[^\n]*about two minutes[^\n]*answer nothing/);
    assert.match(fs.readFileSync(path.join(ROOT, "README.md"), "utf8"), /a second hook refuses a shell command[^\n]*only when you started it in `bypassPermissions` mode/);
  });
});

// A busy computer (#1079): `git` is a stand-in, first in PATH. Both channels wait at the same time. Where git never answers, the
// script asks it twice, for the session's folder and for the shell's. The late one is over the 5 s the script once gave it, and far under what it gives now.
test("in both channels a git that answers after five and a half seconds still gives the refusal, and one that never answers leaves the prompt and no process", async () => {
  const real = path.join(execFileSync("git", ["--exec-path"], { encoding: "utf8" }).trim(), "git");
  await Promise.all(CHANNELS.flatMap(([channel, prefix, list]) => [["answers after 5.5 s", `sleep 5.5; exec "${real}" "$@"`], ["never answers", 'echo $$ >> "$0.pids"; exec sleep 300']].map(async ([how, lines]) => {
    const l = lab(prefix, list), git = path.join(l.bin, "git"), what = `${channel}: a git that ${how}`;
    put(git, `#!/bin/sh\n${lines}\n`); fs.chmodSync(git, 0o755);
    if (how !== "never answers") return l.refused(what);
    await l.silent(what);
    const pids = fs.readFileSync(git + ".pids", "utf8").trim().split("\n");
    assert.ok(pids.length === 2 && pids.every(pid => !spawnSync("ps", ["-o", "command=", "-p", pid], { encoding: "utf8" }).stdout.includes("sleep 300")), `${what}: ${pids}`);
  })));
});

for (const [channel, prefix] of CHANNELS) test(`${channel}: what the script waits for, taken together, ends at least 5 s before the time hooks.json gives it`, () => {
  // Read from the text: the script runs when it is loaded.
  const [, git, orca] = fs.readFileSync(path.join(ROOT, prefix, "skills/hub/scripts/noprompt.cjs"), "utf8").match(/^const LIMITS = \{ git: (\d+), orca: (\d+) \};/m) || [];
  const [{ hooks: [{ timeout }] }] = JSON.parse(fs.readFileSync(path.join(ROOT, prefix, "hooks/hooks.json"), "utf8")).hooks.PermissionRequest;
  assert.ok(2 * git + Number(orca) + 5000 <= timeout * 1000, `2 * ${git} + ${orca} ms of ${timeout} s`);
});

test("a change to the script always asks for a run of a real hub", () => assert.ok(require("../.github/scripts/sandboxcheck.cjs").RISKY.includes("skills/hub/scripts/noprompt.cjs")));
