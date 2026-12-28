"use strict";
const { spawn } = require("node:child_process");
const readline = require("node:readline");
const path = require("node:path");

async function withConfig(dir, fn) {
  const child = spawn("codex", ["app-server"], {
    cwd: dir, env: { ...process.env, CODEX_HOME: dir }, stdio: ["pipe", "pipe", "ignore"],
  });
  const lines = readline.createInterface({ input: child.stdout });
  let id = 0;
  const pending = new Map();
  function fail() {
    for (const { reject } of pending.values()) reject(new Error("Codex app-server disconnected"));
  }
  child.on("error", fail);
  child.on("exit", fail);
  child.stdin.on("error", fail);
  lines.on("line", line => {
    try {
      const message = JSON.parse(line);
      const request = pending.get(message.id);
      if (!request) return;
      if (message.error) request.reject(new Error("Codex app-server rejected a config operation"));
      else request.resolve(message.result);
    } catch {}
  });
  async function rpc(method, params) {
    const requestId = ++id;
    let timer;
    try {
      return await new Promise((resolve, reject) => {
        pending.set(requestId, { resolve, reject });
        timer = setTimeout(() => reject(new Error("Codex config request timed out")), 12000);
        child.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: requestId, method, params }) + "\n");
      });
    } finally {
      clearTimeout(timer);
      pending.delete(requestId);
    }
  }
  try {
    await rpc("initialize", { clientInfo: { name: "vera-statusline", version: "1.0" } });
    child.stdin.write(JSON.stringify({ jsonrpc: "2.0", method: "initialized" }) + "\n");
    const response = await rpc("config/read", { includeLayers: true });
    const user = response.layers?.find(layer => layer.name?.type === "user");
    if (!user) throw new Error("Codex did not expose its user configuration layer");
    const read = user.config || {};
    async function write(values) {
      const edits = Object.entries(values).map(([keyPath, value]) => ({
        keyPath, value: value ?? null, mergeStrategy: "replace",
      }));
      const result = await rpc("config/batchWrite", {
        edits, filePath: user.name.file || path.join(dir, "config.toml"), expectedVersion: user.version,
      });
      if (result?.overriddenMetadata) throw new Error("Codex reports a higher-priority configuration override");
    }
    return await fn(read, write, response.config);
  } finally {
    lines.close();
    child.stdin.end();
    child.kill();
  }
}
module.exports = { withConfig };
