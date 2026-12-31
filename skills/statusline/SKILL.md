---
name: statusline
disable-model-invocation: true
description: Use when the developer invokes /vera:statusline or $vera:statusline to inspect, install, diagnose, update, or uninstall the Vera terminal status line for Claude Code or Codex.
---

# Vera statusline

Manage the status line for the client running this skill. Use `claude` in Claude Code or `codex` in Codex for `<client>` below. Do not guess from which executables are installed. All commands use the current client's configuration directory (including `CLAUDE_CONFIG_DIR` or `CODEX_HOME`). Run the script from this skill's directory using its resolved path, quoted if it contains spaces:

```sh
node "<skill>/scripts/setup.cjs" <client> <action>
```

| Invocation argument | Action |
|---|---|
| None | `status`: report the current setup and available commands. |
| `install` | Install or update the renderer and its settings. |
| `doctor` | Read-only check of settings, runtime, renderer, and the Node that starts it. |
| `uninstall` | Restore the settings saved at the first install and remove Vera's renderer. |

The Claude renderer uses the separately distributed Claude HUD plugin (0.23.0 or newer, Node 22.18 or newer). If install reports it missing, explain the dependency and, as part of the requested install, run `claude plugin marketplace add jarrodwatts/claude-hud` if needed, then `claude plugin install claude-hud@claude-hud --scope user` and retry. Do not run the upstream HUD setup, which would replace the status line. An optional macOS usage bridge reads Claude Code's existing OAuth access token via Keychain to query Anthropic's usage endpoint, with caching and no token refresh. Enable it by adding `--usage-bridge` to install only when the developer asks for that behavior. The standard setup uses the client's reported usage and works without Keychain or Orca.

Only install and uninstall edit settings. They keep previous status-line settings in the configuration directory, separate from plugin versions. If a setting changed independently since installation, report the conflict and do not overwrite it. Do not replace whole client settings or edit another profile. After install or uninstall, run doctor, explain its result and tell the developer to open a fresh client session if needed. For an uninstall, report whether the prior configuration was restored. A plain invocation or doctor must not install anything. Do not install, update, or remove Vera itself through this skill.
