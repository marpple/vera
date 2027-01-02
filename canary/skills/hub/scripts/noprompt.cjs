#!/usr/bin/env node
"use strict";
// Run by the plugin's hook (hooks/hooks.json, PermissionRequest) when Claude Code is about to ask for permission for a shell
// command, not by the hub: it runs in every session of every user who has the plugin. At the level `high` nobody has to be
// at the terminal, and a line that Claude Code cannot check, or an rm of a critical path, asks in every mode and no rule can
// approve it. In the session of an open hub at `high`, in its subagents and in its workers this script refuses such a line and
// says how to write it again. It approves no command, changes no setting, writes nothing and never fails: it always exits 0.
//   stdin: the hook's JSON ({ cwd, permission_mode, tool_name, tool_input, permission_suggestions })
// The open hubs are listed in <git common dir>/vera-canary-hubs, as for compacted.cjs. Their state.js is read as data, never run.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { isatty } = require("node:tty");
const { execFileSync } = require("node:child_process");

const MESSAGE = `Vera hub: this line was refused and did not run. This hub works at the level \`high\`, where nobody is there to answer a permission prompt, and Claude Code was about to ask: it could not check the line, or the line removes something it protects.
Do not send the line again as it is. Write it again once, so that Claude Code can check it:
- Send one simple command a call, or a few joined with \`&&\`, in words that bash and zsh read alike.
- What has a loop, a function, \`sh -c\`, an expansion that only zsh knows, nested quotes, or \`rm\` text as data, and removes nothing, goes into a script file that you write with your file tool. Then run that file with \`node\` or \`bash\`.
- A removal, by \`rm\` or in any other way, goes into no script, and neither does a push, a merge or any command that a deny or an ask rule names. Send it alone, a removal as \`rm\` with each path written out, so that Claude Code checks it. If it already stood alone like that, leave it undone.
- What is refused again stays undone: go on with what needs none of it, and name it in your report; a worker tells the hub, as rule 13 of its protocol says. A step of the stop list is a question to the hub or the developer, as before. Never change a permission mode, a setting or a hook to get past a prompt.
This answer is Vera's own: what "Precedence" in SKILL.md and rule 13 say of a refused command holds for a line that is refused again after it.`;

// What the script waits for at most, in ms: git twice and orca once, 23 s of the 30 that hooks.json gives the hook. With a git that
// takes longer nothing is said, and the prompt stays (#1079).
const LIMITS = { git: 10000, orca: 3000 };
const read = (cmd, args, timeout) => execFileSync(cmd, args, { encoding: "utf8", timeout, killSignal: "SIGKILL", stdio: ["ignore", "pipe", "ignore"] }); // a signal it cannot ignore
const lines = text => text.split("\n").map(l => l.trim()).filter(Boolean);
const real = p => fs.realpathSync(p).normalize("NFC"); // git prints the on-disk form of a name, state.js holds what the hub typed

// The session's own repo folder. A `cd` of the shell moves cwd, also out of the repo, and not the folder the session started in.
function place(cwd) {
  for (const dir of [process.env.CLAUDE_PROJECT_DIR, cwd]) try {
    const [top, own, common] = lines(read("git", ["-C", dir, "rev-parse", "--path-format=absolute", "--show-toplevel", "--absolute-git-dir", "--git-common-dir"], LIMITS.git));
    return { top, own, common };
  } catch { /* not set, gone, or no repo */ }
}

const openHubsAtHigh = common => lines(fs.readFileSync(path.join(common, "vera-canary-hubs"), "utf8")).flatMap(hub => {
  try {
    const S = require("./statefile.cjs").topFields(fs.readFileSync(path.join(hub, "state.js"), "utf8"), ["closed", "autonomy", "hubWorktree", "runId"]);
    return path.isAbsolute(hub) && S.closed !== true && S.autonomy === "high" ? [S] : [];
  } catch { return []; }
});

// A worker works in a worktree that allow.cjs wrote the rules of `high` for: the record stands in the worktree's git folder,
// so a new name of the worktree changes nothing. Those rules allow Bash, so in every mode but two only a line that no rule
// approves is left to ask. In auto and plan mode the classifier may have stopped it, and another form would go round that.
function isWorker({ own }, mode) {
  try { return !["auto", "plan"].includes(mode) && JSON.parse(fs.readFileSync(path.join(own, "vera-hub-allow.json"), "utf8")).level === "high"; } catch { return false; }
}

// The hub is the session whose terminal holds the Run of a hub in this folder, and its subagents are in that session: another
// session in the folder is not. In a mode that asks for ordinary commands a hub without its prompts could run nothing.
function isHub({ top }, mode, hubs) {
  if (mode !== "bypassPermissions") return false;
  const here = hubs.filter(S => { try { return S.runId && real(S.hubWorktree) === real(top); } catch { return false; } });
  if (!here.length) return false;
  const { runId } = JSON.parse(read("orca", ["orchestration", "run-current", "--json"], LIMITS.orca)).result;
  return here.some(S => S.runId === runId);
}

// Whether one of the developer's ask rules may name the line: then the prompt is theirs. The files are the ones `allow.cjs
// explain` reads and those of the folders the session started in and works in.
function developerAsks({ top, common }, cwd, line) {
  const main = path.dirname(common), dirs = [top, main, process.env.CLAUDE_PROJECT_DIR, cwd].filter(d => d && typeof d === "string"), own = [process.env.CLAUDE_CONFIG_DIR, path.join(os.homedir(), ".claude")].filter(Boolean);
  const policy = process.platform === "darwin" ? "/Library/Application Support/ClaudeCode" : "/etc/claude-code", more = path.join(policy, "managed-settings.d");
  const there = how => { try { return how(); } catch (e) { if (["ENOENT", "ENOTDIR"].includes(e.code)) return null; throw e; } };
  try {
    return [...dirs.flatMap(d => ["settings.json", "settings.local.json"].map(n => path.join(d, ".claude", n))), ...own.flatMap(d => ["settings.json", "remote-settings.json"].map(n => path.join(d, n))),
      path.join(policy, "managed-settings.json"), ...(there(() => fs.readdirSync(more)) || []).filter(n => n.endsWith(".json")).map(n => path.join(more, n)),
      ...["", os.userInfo().username].map(u => path.join("/Library/Managed Preferences", u, "com.anthropic.claudecode.plist"))]
      .some(f => [JSON.parse(there(() => fs.readFileSync(f, "utf8"))?.trim() || "{}").permissions?.ask ?? []].flat().some(rule => mayName(String(rule), line, [top, main, process.env.CLAUDE_PROJECT_DIR || top, ...own], dirs)));
  } catch { return true; } // a file that cannot be read may hold such a rule; an empty one holds none
}
const plain = t => t.normalize("NFC").replace(/\\\n|['"\\]/g, "").replace(/\s+/g, " ");
// Whether the text holds the parts one after the other: what a rule with a * between them asks. The time of one regular expression for it grows steeply with the text.
const inOrder = (parts, text) => { let at = 0; return parts.every(p => { const i = text.indexOf(p, at); at = i + p.length; return i >= 0; }); };
function mayName(rule, line, roots, dirs) {
  const [, tool, body] = rule.match(/^\s*([^(]*?)\s*(?:\(([^]*)\))?\s*$/) || [rule, "*"];
  if (/^bash$/i.test(tool) || tool.includes("*")) return body === undefined || inOrder(plain(body).replace(/(:| )\*$/, "*").split("*"), plain(line));
  if (!/^(read|edit|write|notebookedit|multiedit)$/i.test(tool)) return false; // a rule for another tool reaches no command
  return body === undefined || mayReach(body, line, roots, dirs);
}
// The names that a name with groups in it, such as {a,b} or (a|b), stands for, or null for more than 64 of them.
function written(name, group, sign) {
  let all = [name];
  for (let m; (m = all[0].match(group));) {
    if (all.length * m[1].split(sign).length > 64) return null;
    all = all.flatMap(one => one.match(group)[1].split(sign).map(part => one.replace(group, () => part)));
  }
  return all;
}
// The names in the line that hold a pattern (*, ?, [ab] or {a,b}), quoted or not, since a program may read a quoted one itself. Each is cut at what the
// pattern, or a variable in it, leaves open; a command inside ${…} is read. Arithmetic and the last branch of a case hold a * that is no name.
const SIGNS = /[\s/;&|()<>`{},$=]+/;
const patterns = said => said.replace(/\(\([\w\s$=<>+*%-]*\w\s*\)\)|(?<=case \S+ in |;; ?)\(?\*\)/g, " ").replace(/\$(\{((?!\$\(|`)[^{}])*\}|\w+|[?*@#!$-])/g, "\0").replace(/\{[^{}\s]*\}/g, g => /,|\.\./.test(g) ? "*" : g)
  .replace(/\[[^\s[\]]+\]|\?/g, "*").split(SIGNS).filter(w => w.includes("*")).map(w => w.split(/[*\0[\]]/));
// Whether a name of a rule and one of the line can be the same: their starts and their ends agree, and the one without a * holds the parts of the other.
// A * at the start stands for no name that begins with a dot, as in the shell. A name with a blank or a sign is cut in the line, so a pattern may be it.
const fits = (rule, name) => name.length > 1 && !name[0] && rule[0].startsWith(".") ? false : name.length > 1 && SIGNS.test(rule.join("")) ? true
  : (rule[0].startsWith(name[0]) || name[0].startsWith(rule[0])) && (rule.at(-1).endsWith(name.at(-1)) || name.at(-1).endsWith(rule.at(-1))) && (rule.length > 1 || inOrder(name, rule[0])) && (name.length > 1 || inOrder(rule, name[0]));
// A rule for files may reach the line when each folder and file it names stands in the line, fits a pattern there or is a folder the session is in; or
// when an rm in the line names one of them. Letters count in either case. In doubt it does.
function mayReach(body, line, roots, dirs) {
  // A dot right before a pattern at the start of a name is one of a regular expression, never of a file name. With nothing but the pattern behind it, the name goes too.
  // Behind ), } or a backtick the name has begun: there the dot goes and the pattern stays.
  const text = plain(line).toLowerCase().replace(/(?<=[)}`])\.(?=[*?[])/g, "").replace(/(?<![^\s/;&|()<>`{},$=:])\.(?=[*?[])((?:[*?]|\[[^\s[\]]*\])+(?![^\s/;&|()<>`{},$=:]))?/g, "");
  const apart = text.split(" ").map(word => written(word, /\(([^\s()|]*\|[^\s()]*)\)/, "|")), more = [text, ...apart.filter(Boolean).filter(names => names.length > 1).flat()].join(" ");
  const said = plain(line).toLowerCase() + " " + more, far = body.startsWith("//") ? ["/"] : body.startsWith("~") ? [os.homedir()] : null;
  const rules = written(plain(body.replace(/\\[^]/g, "*").replace(/\[[^\]/]*\]|\?/g, "*")).toLowerCase(), /\{([^{}]*)\}/, ",");
  if (!rules || apart.includes(null) || /[[\]{}]/.test(rules[0])) return true; // too many names, or a pattern that this does not read
  // A folder counts by its names below the place the rule counts from: the root, the home folder, or one of the session's. Where the shell stands outside
  // all of these, or the rule goes up with .., each name of the folder counts. The line may go back to a folder the session was in.
  const forms = dir => { try { return [dir, fs.realpathSync(dir)]; } catch { return [dir]; } }, from = (far || roots).flatMap(forms), whole = dir => dir.split(path.sep), cwd = forms(dirs.at(-1)).at(-1);
  const below = dir => from.map(root => whole(path.relative(root, dir))).filter(way => way[0] !== "..").flat(), up = /(^|\/)\.\.(\/|$)/.test(body);
  const folders = [...dirs.flatMap(forms).flatMap(up ? whole : below), ...(far || below(cwd).length ? [] : whole(cwd))].map(name => [plain(name).toLowerCase()]);
  const open = patterns(more), words = /\brm\b/.test(said) ? [...said.split(SIGNS).map(word => [word]), ...open] : [];
  return rules.map(r => r.split("/").map(n => n.split("*")).filter(parts => parts.some(p => /[^.~]/.test(p)))).some(names =>
    names.every(n => n.every(p => said.includes(p)) || [...folders, ...open].some(name => fits(n, name))) || names.some(n => words.some(word => fits(n, word))));
}

// Codex reads the same hooks.json and asks for ordinary commands too: its input holds turn_id, and there nothing is said.
// permission_suggestions is what a prompt offers to allow from now on: filled for an ordinary command, left out where the
// developer's own rule or hook asks, and empty for a line that no rule can approve (measured on Claude Code 2.1.358).
function refuses(j) {
  const line = j.tool_input?.command, offers = j.permission_suggestions;
  if (j.hook_event_name !== "PermissionRequest" || j.tool_name !== "Bash" || typeof line !== "string" || "turn_id" in j || !Array.isArray(offers) || offers.length) return false;
  const at = place(j.cwd), hubs = openHubsAtHigh(at.common);
  return hubs.length > 0 && (isWorker(at, j.permission_mode) || isHub(at, j.permission_mode, hubs)) && !developerAsks(at, j.cwd, line);
}

let out = "";
try {
  // Not process.stdin.isTTY: it makes the pipe one that answers EAGAIN to a read before the client has written.
  if (!isatty(0) && refuses(JSON.parse(fs.readFileSync(0, "utf8")))) out = JSON.stringify({ hookSpecificOutput: { hookEventName: "PermissionRequest", decision: { behavior: "deny", message: MESSAGE } } });
} catch { /* nothing is said: Claude Code asks as it would without this hook */ }
process.stdout.on("error", () => process.exit(0)); // a reader that went away
process.stdout.write(out, () => process.exit(0));
