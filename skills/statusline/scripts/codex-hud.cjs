"use strict";
const path = require("node:path");
const { execFile, execFileSync } = require("node:child_process");
const readline = require("node:readline");
const { bar } = require("./style.cjs");

const URI = "ui://vera-statusline/footer";
const TOOL = {
  name: "statusline", title: "Vera Statusline", description: "Render the Codex terminal status line.",
  inputSchema: { type: "object", properties: {} },
  _meta: { "openai/ui": { entrypoints: [{ type: "statusline", resourceUri: URI }] } },
};
const LABEL = "#7d7d7d", BACKGROUND = [38, 38, 38];
const hex = rgb => "#" + rgb.map(c => c.toString(16).padStart(2, "0")).join("");
function text(value, color, props = {}) {
  value = String(value).replace(/[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g, "");
  return { type: "text", children: [value], props: { ...(color ? { color } : {}), ...props } };
}
const label = value => text(value, LABEL);
const separator = (mark = "│") => label(mark);
const group = (...children) => ({ type: "text", children });

function gauge(value, used) {
  const g = bar(value, used), color = hex(g.rgb);
  const dim = hex(g.rgb.map((c, i) => Math.round((c + BACKGROUND[i]) / 2)));
  return [group(text(g.filled, color), text(g.empty, dim)), text(g.value + "%", color)];
}

function duration(seconds) {
  const minutes = Math.max(1, Math.ceil(seconds / 60));
  if (minutes < 60) return minutes + "m";
  const h = Math.floor(minutes / 60), m = minutes % 60;
  return h >= 24 || !m ? h + "h" : h + "h " + m + "m";
}
function elapsed(seconds) {
  if (seconds < 60) return "<1m";
  const minutes = Math.floor(seconds / 60);
  return minutes < 60 ? minutes + "m" : Math.floor(minutes / 60) + "h " + (minutes % 60) + "m";
}
function windowLabel(minutes) {
  if (minutes === 300) return "5h";
  if (minutes === 10080) return "Weekly";
  if (minutes && minutes % 1440 === 0) return minutes / 1440 + "d";
  if (minutes && minutes % 60 === 0) return minutes / 60 + "h";
  return minutes ? minutes + "m" : "Limit";
}
const gitCache = new Map(), prCache = new Map(), firstSeen = new Map();
const env = () => ({ ...process.env, GIT_OPTIONAL_LOCKS: "0", GH_PROMPT_DISABLED: "1" });
function runGit(args, cwd) {
  try { return execFileSync("git", args, { cwd, env: env(), encoding: "utf8", timeout: 1000, stdio: ["ignore", "pipe", "ignore"] }); }
  catch { return null; }
}
function gitInfo(cwd, now) {
  const cached = gitCache.get(cwd);
  if (cached && now - cached.at < 3) return cached.info;
  const status = runGit(["status", "--porcelain=v2", "--branch"], cwd);
  let info = null;
  if (status !== null) {
    const lines = status.trimEnd().split("\n");
    let branch = lines.find(s => s.startsWith("# branch.head "))?.slice(14);
    if (branch === "(detached)") branch = lines.find(s => s.startsWith("# branch.oid "))?.slice(13, 20) || "detached";
    const dirty = lines.some(s => s && !s.startsWith("#"));
    let added = 0, deleted = 0;
    for (const line of (runGit(["diff", "HEAD", "--numstat"], cwd) || "").split("\n")) {
      const [a, d] = line.split("\t");
      if (/^\d+$/.test(a) && /^\d+$/.test(d)) { added += Number(a); deleted += Number(d); }
    }
    info = { branch, dirty, added, deleted };
  }
  gitCache.set(cwd, { at: now, info });
  return info;
}
function prNumber(cwd, branch, now) {
  const key = cwd + "\0" + branch;
  let entry = prCache.get(key);
  if (!entry) { entry = { checked: -Infinity, value: null, pending: false }; prCache.set(key, entry); }
  if (!entry.pending && now - entry.checked >= 300) {
    entry.pending = true;
    execFile("gh", ["pr", "view", "--json", "number", "--jq", ".number"], { cwd, env: env(), timeout: 10000 }, (err, stdout) => {
      entry.checked = Date.now() / 1000;
      entry.pending = false;
      entry.value = !err && /^\d+$/.test(stdout.trim()) ? Number(stdout.trim()) : null;
    });
  }
  return entry.value;
}

function firstLine(state, now) {
  const thread = state.thread || {}, model = thread.model || {};
  const name = [model.display_name || model.id || "Codex", model.reasoning_level].filter(Boolean).join(" ");
  const tier = model.service_tier;
  const modelLabel = ["fast", "ultrafast", "ultra_fast"].includes(tier)
    ? group(text("[" + name + " ", "cyan"), text("⚡ " + (model.service_tier_display_name || (tier === "fast" ? "Fast" : "Ultra Fast")), "yellow"), text("]", "cyan"))
    : text("[" + name + "]", "cyan");
  const items = [modelLabel];
  const cwd = thread.workspace?.cwd;
  if (cwd) {
    items.push(separator(), text(path.basename(cwd) || cwd, "yellow"));
    const info = gitInfo(cwd, now);
    if (info?.branch) {
      items.push(group(text("git:(", "magenta"), text(info.branch + (info.dirty ? "*" : ""), "cyan"), text(")", "magenta")));
      if (info.added || info.deleted) items.push(group(text("+" + info.added, "green"), " ", text("-" + info.deleted, "red")));
      const pr = prNumber(cwd, info.branch, now);
      if (pr) items.push(text("#" + pr, "cyan"));
    }
  }
  if (thread.name) items.push(separator(), label(thread.name));
  const runState = thread.agent?.state, permissions = thread.permissions?.display_name;
  if (runState || permissions) {
    items.push(separator());
    if (runState) items.push(text(runState, runState === "ready" ? LABEL : "status-state", { italic: true }));
    if (runState && permissions) items.push(label("·"));
    if (permissions) items.push(label(permissions));
  }
  if (thread.id) {
    if (!firstSeen.has(thread.id)) firstSeen.set(thread.id, now);
    items.push(separator(), label("⏱ " + elapsed(now - firstSeen.get(thread.id))));
  }
  return items;
}

function secondLine(state, now) {
  const context = state.thread?.usage?.context || {};
  const used = context.used_percentage ?? (context.context_window_size && context.used_tokens != null ? context.used_tokens / context.context_window_size * 100 : 0);
  const items = [label("Context"), ...gauge(Number.isFinite(used) ? used : 0, true)];
  let i = 0;
  for (const snapshot of state.account?.rate_limits || []) {
    const prefix = snapshot.limit_id !== "codex" ? snapshot.limit_name : null;
    for (const window of [snapshot.primary_limit, snapshot.secondary_limit]) {
      if (!Number.isFinite(window?.used_percent)) continue;
      const name = [prefix, windowLabel(window.window_minutes)].filter(Boolean).join(" ");
      items.push(separator(i++ === 0 ? "│" : "|"), label(name), ...gauge(100 - window.used_percent, false));
      if (window.resets_at > now) items.push(text("(" + duration(window.resets_at - now) + ")"));
    }
  }
  return items;
}
function render(state, now = Date.now() / 1000) {
  const lines = [firstLine(state, now), secondLine(state, now)];
  return { type: "col", props: { gap: 0 }, children: lines.map(children => ({ type: "row", props: { gap: 1, rowGap: 0, wrap: "wrap" }, children })) };
}
function respond(method, params) {
  switch (method) {
    case "initialize": return { protocolVersion: "2025-06-18", capabilities: { tools: {}, resources: {} }, serverInfo: { name: "vera-statusline", version: "1.0" } };
    case "ping": return {};
    case "tools/list": return { tools: [TOOL] };
    case "tools/call": if (params.name === TOOL.name) return { content: [{ type: "text", text: "The statusline resource is " + URI }] }; break;
    case "resources/list": return { resources: [{ name: "footer", uri: URI, mimeType: "application/json" }] };
    case "resources/templates/list": return { resourceTemplates: [] };
    case "resources/read": {
      if (params.uri !== URI) break;
      let tree;
      try { tree = render(params._meta?.["com.openai/codex-statusline-state"] || {}); }
      catch { tree = text("Vera statusline: invalid snapshot", "red"); }
      return { contents: [{ uri: URI, mimeType: "application/json", text: JSON.stringify(tree) }] };
    }
  }
  throw Object.assign(new Error("Unknown method or resource"), { code: -32601 });
}
if (require.main === module) readline.createInterface({ input: process.stdin }).on("line", line => {
  let id = null;
  try {
    const request = JSON.parse(line);
    if (!request || typeof request.method !== "string") throw Object.assign(new Error("Invalid request"), { code: -32600 });
    if (!Object.hasOwn(request, "id")) return;
    id = request.id;
    console.log(JSON.stringify({ jsonrpc: "2.0", id, result: respond(request.method, request.params || {}) }));
  } catch (error) {
    console.log(JSON.stringify({ jsonrpc: "2.0", id, error: { code: error.code || (error instanceof SyntaxError ? -32700 : -32602), message: "Invalid statusline request" } }));
  }
});
module.exports = { render, respond, URI };
