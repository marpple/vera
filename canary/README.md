# Vera Canary

A public, opt-in preview for testing dashboard tickets and interactive walkthroughs.
Installing or updating `vera@mco` does not enable this plugin. Use a new session and a separate worktree.
Never run both channels on the same feature. Canary is not an access-controlled beta.

Once the marketplace change lands, refresh your existing mco marketplace and install only if you want the preview:

| Client | Refresh | Install | Invoke |
| --- | --- | --- | --- |
| Claude Code | `claude plugin marketplace update mco` | `claude plugin install vera-canary@mco` | `/vera-canary:hub` |
| Codex | `codex plugin marketplace upgrade mco` | `codex plugin add vera-canary@mco` | `$vera-canary:hub` |

Look for VERA CANARY above the dashboard and walkthrough. Ask a question at low or medium and follow the answer back to the cited line. A browser request is never merge permission.

Canary keeps its hubs in `_hub-canary` and registers them in `vera-canary-hubs`. Finish or stop those runs with Canary before uninstalling it. Do not move a run between channels. Uninstall with `claude plugin uninstall vera-canary@mco` or `codex plugin remove vera-canary@mco`; keep the mco marketplace and stable plugin. Restart the session.

## Maintaining the preview

This is a standalone snapshot, not a symlink into the stable plugin cache. From the repository root with full history, run `node tools/package-canary.cjs candidate` into a new directory and compare its skills, hooks and manifest with this package before refreshing. The script applies the pilot diff to the current stable skill, then namespaces the preview. If it no longer applies, reconcile the pilot with stable manually. Keep this README. Bump the preview manifest and skill version together, independently of stable. Run the preview in the sandbox before merging changes; never promote by renaming its cache.
