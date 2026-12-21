# Maintaining Stable and Canary

The [marketplace](../.claude-plugin/marketplace.json) lists `vera` (Stable at the repo root) and `vera-canary` (Canary in `canary/`). Each has its own hub skill, manifest and version. Use separate worktrees and slugs; never run both on the same live feature. Keep hub folders and compaction registries separate. See [Vera Canary](../canary/README.md) for installation, packaging and removal.

## Route a change

| Type | Decision | Source and example |
| --- | --- | --- |
| CORE | Fix or extend accepted behavior | Fix a shared resume bug in `skills/hub/scripts/statecheck.cjs`; refresh Canary from the root. |
| EXPERIMENT | Evaluate behavior, design or compatibility | Fix a narrow ticket layout in the dashboard experiment; leave Stable unchanged. |
| PROMOTION | Graduate a named, tested experiment with explicit developer acceptance | Promote the dashboard while keeping interactive walkthroughs in Canary. |
| TOOLING | Change the maintainer workflow, not runtime behavior | Improve packaging, tests or this guide. |

A bug is a reason for a change, not a channel. Reproduce it where it occurs and identify the existing contract. A Stable-only bug starts at the root; compare Canary for overlap. An experiment-only bug stays in its experiment. Follow [SECURITY.md](../SECURITY.md) for security issues. Preview status never relaxes permission, approval or data-preservation rules; changes to those rules need separate policy review.

## Locate the source

- Root `skills/hub/` and `hooks/` own shared behavior. The [skill guide](../skills/AGENTS.md) maps instructions, scripts and templates. Root `tests/` and `docs/render.cjs` verify and illustrate Stable.
- `tools/package-canary.cjs` builds the standalone preview. `canary/skills/`, `canary/hooks/` and the preview manifest are packaged outputs. Follow the [preview maintenance steps](../canary/README.md#maintaining-the-preview) to generate into a new directory and compare the package. Resolve conflicts in the source and experiment, not by maintaining two copies of a common fix or silently dropping a feature.
- Use the packager in current `main`. The original packager applies a combined historical pilot diff, with no selective promotion command. An automated drift check, feature patches, a profile and selective exports are proposed in [#189](https://github.com/marpple/vera/issues/189); until they land, do not assume their files or options exist. Follow the Canary README for the procedure available on main.
- Before editing packaging inputs or shared behavior, generate a candidate from the clean base and compare it with the tracked preview. Record the base commit and any existing differences. After editing, compare against this baseline and the tracked package to distinguish stale files from omissions introduced by the change. Resolve or track inherited drift explicitly; do not hide it in the new change.

## Change record

Copy this into the issue or pull request under its existing headings (the pull request's `## What` and `## Verification`). Complete the record before editing; update it with evidence before review.

```text
Type / affected channels / feature:
Existing contract or hypothesis:
Source / packaged paths:
State, permissions and compatibility impact:
Success criteria / rollback:
Evidence (commit, channel, version, client, autonomy, expected / observed, gaps):
Promotion decision and scope (if applicable):
```

For a small documentation-only change, one line is enough (e.g., `TOOLING / neither runtime / documentation; verify links and existing tests`). Remove secrets and private data.

For an experiment, agree on the hypothesis and success criteria, dogfood it in Canary, record observed feedback in the issue, and revise and repeat affected checks. Meeting the criteria makes it ready for a promotion decision, not approved for Stable. Record explicit acceptance of the selected scope or keep it in Canary; if withdrawn, follow recovery below.

## Develop and verify

1. **CORE:** For the shared resume bug, reproduce it in each affected channel. Fix the root script and its regression test (`tests/statecheck.test.cjs`). Regenerate Canary; confirm the fix is present and the experiments remain. Exercise resume and state preservation in both channels. Do not hold a critical Stable fix for an unrelated experiment: record any preview conflict and track its resolution; do not claim Canary is fixed until verified.
2. **EXPERIMENT:** For the ticket layout bug, edit the experiment that yields `canary/skills/hub/templates/dashboard.html`. Investigate in a candidate, then keep the fix in the packaging input. If the current packager cannot express it, coordinate that input change with #189 before merging; do not ship a hand-edited snapshot that regeneration would erase. Check that the root dashboard is unchanged, add a preview regression check, and exercise narrow and wide layouts and both locales.
3. **Checks:** Run focused regression tests and `node --test` at the root. For channel identity and compaction isolation, run `node --test tests/canary.test.cjs`. Compare a fresh Canary candidate when shared behavior, experiment inputs or packaging change. Matching output proves reproducibility, not behavior. Record intermittent test failures and reproduction conditions, investigate them, and keep the assertions; a successful retry alone does not resolve a failure.
4. **Real use:** Follow [Trying a change in a real hub](../tests/AGENTS.md#trying-a-change-in-a-real-hub). Load only the copy under test (root for Stable, `canary/` for Canary). Use equivalent but separate sandbox features for shared or promoted changes; for preview-only runtime changes, run Canary and check that Stable is unchanged. Reach affected clients, autonomy levels, approval boundaries, file links, layouts, compaction or resume as applicable. Record observed and untested cases.

The `sandbox` check currently watches root `skills/` and `hooks/`, not `canary/`. Record the Canary run in `## Verification` even when the check passes without it. For root skill or hook changes, keep the required `### Sandbox run` and `Ran on: <full hash>` format in [AGENTS.md](../AGENTS.md#check). Documentation-only TOOLING changes need the normal tests and required checks, not a live hub; packaging changes that affect runtime output need the corresponding real-use evidence. Do not bump either version in development pull requests.

## Promote a selected feature

1. Record explicit developer acceptance, scope, evidence and rollback. Branch from current `origin/main` under the [contribution rules](../CONTRIBUTING.md). Dashboard acceptance is not walkthrough acceptance, permission to merge or a release decision.
2. Prepare a channel-neutral review diff. For dashboard only, review `skills/hub/templates/dashboard.html`, `skills/hub/references/dashboard.md`, `tests/dashboard-lang.test.cjs` and `tests/fixtures/dashboard-ko.json`. Leave the walkthrough template, reference and feedback handling in `sync.cjs` and `SKILL.md` in Canary. Keep those walkthrough changes together until tests prove a safe split. Use the packager's selection procedure if available; otherwise inspect the historical pilot diff named in the script. Check the selected patch on the clean base with `git apply --check` before applying. If the packager cannot retire just the dashboard input, finish input separation before merging.
3. Apply the reviewed feature to the root and retire its experimental input. Regenerate Canary and confirm it matches the pre-promotion candidate from the same base, with unrelated experiments intact. Check Stable for unintended preview branding, invocation names, hub folders and compaction registries. Port tests and render Stable screenshots as required by [AGENTS.md](../AGENTS.md). Verify both a new Stable hub and an existing one on resume without replacing a live `state.js`.
4. Follow the normal issue, pull request, review and sandbox gates. Release Stable separately through [Releasing](../README.md#releasing). For Canary, regenerate from its independent version source and keep the manifest and skill version equal, following the [preview maintenance steps](../canary/README.md#maintaining-the-preview). The original packager holds the version in its manifest construction. The root manifest triggers the Stable release workflow; changing only the preview manifest does not.
5. Check each channel separately after publication. For Stable follow [Update](../README.md#update); for Canary follow its marketplace refresh instructions and use the preview-specific update notice, targeting `vera-canary@mco` rather than `vera@mco`. Reload or restart and invoke that channel. Compare `claude plugin list` or `codex plugin list` with the intended version of each package; the other channel must stay on its own version unless independently released.

## Recover or withdraw

Preserve active hub data. For a failed promotion, revert it through a new issue and pull request; restore the matching experiment input, tests and Stable screenshots. Regenerate and compare Canary, and repeat affected tests and sandbox cases. For a preview-only regression, withdraw or fix its input without changing Stable. If an affected version was published, ship a new corrective version of that channel rather than reusing a cached version. Follow the Canary README to stop or finish active preview hubs before uninstalling; never move a live hub between channels.
