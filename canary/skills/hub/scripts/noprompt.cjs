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
- A removal, by \`rm\` or in any other way, goes into no script. Send it alone, as \`rm\` with each path written out, so that Claude Code checks it. If it already stood alone like that, leave it undone.
- What is refused again stays undone: go on with what needs none of it, and name it in your report; a worker tells the hub, as rule 13 of its protocol says. A step of the stop list is a question to the hub or the developer, as before. Never change a permission mode, a setting or a hook to get past a prompt.
This answer is Vera's own: what "Precedence" in SKILL.md and rule 13 say of a refused command holds for a line that is refused again after it.`;

const read = (cmd, args, timeout) => execFileSync(cmd, args, { encoding: "utf8", timeout, stdio: ["ignore", "pipe", "ignore"] });
const lines = text => text.split("\n").map(l => l.trim()).filter(Boolean);
const real = p => fs.realpathSync(p).normalize("NFC"); // git prints the on-disk form of a name, state.js holds what the hub typed

// The session's own repo folder. A `cd` of the shell moves cwd, also out of the repo, and not the folder the session started in.
function place(cwd) {
  for (const dir of [process.env.CLAUDE_PROJECT_DIR, cwd]) try {
    const [top, own, common] = lines(read("git", ["-C", dir, "rev-parse", "--path-format=absolute", "--show-toplevel", "--absolute-git-dir", "--git-common-dir"], 5000));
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
  return here.length > 0 && here.some(S => S.runId === JSON.parse(read("orca", ["orchestration", "run-current", "--json"], 3000)).result.runId);
}

// Whether one of the developer's ask rules may name the line: then the prompt is theirs. The files are the ones `allow.cjs
// explain` reads and those of the folders the session started in and works in; a rule counts wherever it counts there.
function developerAsks({ top, common }, cwd, line) {
  const dirs = [top, path.dirname(common), process.env.CLAUDE_PROJECT_DIR, cwd].filter(d => d && typeof d === "string");
  const policy = process.platform === "darwin" ? "/Library/Application Support/ClaudeCode" : "/etc/claude-code", more = path.join(policy, "managed-settings.d");
  const there = how => { try { return how(); } catch (e) { if (["ENOENT", "ENOTDIR"].includes(e.code)) return null; throw e; } };
  try {
    return [...dirs.flatMap(d => ["settings.json", "settings.local.json"].map(n => path.join(d, ".claude", n))),
      ...[process.env.CLAUDE_CONFIG_DIR, path.join(os.homedir(), ".claude")].filter(Boolean).flatMap(d => ["settings.json", "remote-settings.json"].map(n => path.join(d, n))),
      path.join(policy, "managed-settings.json"), ...(there(() => fs.readdirSync(more)) || []).filter(n => n.endsWith(".json")).map(n => path.join(more, n)),
      ...["", os.userInfo().username].map(u => path.join("/Library/Managed Preferences", u, "com.anthropic.claudecode.plist"))]
      .some(f => [JSON.parse(there(() => fs.readFileSync(f, "utf8")) ?? "{}").permissions?.ask ?? []].flat().some(rule => mayName(String(rule), line, dirs)));
  } catch { return true; } // a file that cannot be read may hold such a rule
}
function mayName(rule, line, dirs) {
  const [, tool, body] = rule.match(/^\s*([^(]*?)\s*(?:\(([^]*)\))?\s*$/) || [rule, "*"], plain = t => t.replace(/\\\n|['"\\]/g, "").replace(/\s+/g, " ");
  const text = t => t.replace(/(:| )\*$/, "*").split("*").map(p => p.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join("[^]*");
  if (/^bash$/i.test(tool) || tool.includes("*")) return body === undefined || new RegExp(text(plain(body))).test(plain(line));
  if (!/^(read|edit|write|notebookedit|multiedit)$/i.test(tool)) return false; // a rule for another tool reaches no command
  // A rule for files may reach a command that names all of its folders and files, or an rm of one of them. A pattern may be any name.
  const names = (body || "").split(/[/*]+/).filter(n => n && !/^[.~]+$/.test(n)), said = [plain(line), ...dirs].join(" ");
  return /[?[{\\]/.test(body) || names.every(n => said.includes(n)) || (/\brm\b/.test(line) && plain(line).split(/[\s/;]+/).some(n => names.includes(n)));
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
