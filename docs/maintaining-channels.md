# Maintaining Stable and Canary

The [marketplace](../.claude-plugin/marketplace.json) lists `vera` (Stable at the repo root) and `vera-canary` (Canary in `canary/`). Each has its own hub skill, manifest and version. Use separate worktrees and slugs; never run both on the same live feature. Keep hub folders and compaction registries separate. See [Vera Canary](../canary/README.md) for installation, packaging and removal.

## Route a change

| Type | Decision | Source and example |
| --- | --- | --- |
| CORE | Fix or extend accepted behavior | Fix a shared resume bug in `skills/hub/scripts/statecheck.cjs`; refresh Canary from the root. |
| EXPERIMENT | Evaluate behavior, design or compatibility | Try a new card layout on the dashboard; leave Stable unchanged. |
| PROMOTION | Graduate a named, tested experiment with explicit developer acceptance | Promote the card layout while keeping another experiment in Canary. |
| TOOLING | Change the maintainer workflow, not runtime behavior | Improve packaging, tests or this guide. |

A bug is a reason for a change, not a channel. Reproduce it where it occurs and identify the existing contract. A Stable-only bug starts at the root; compare Canary for overlap. An experiment-only bug stays in its experiment. Follow [SECURITY.md](../SECURITY.md) for security issues. Preview status never relaxes permission, approval or data-preservation rules; changes to those rules need separate policy review.

## Locate the source

- Root `skills/hub/` and `hooks/` own shared behavior. The [skill guide](../skills/AGENTS.md) maps instructions, scripts and templates. Root `tests/` and `docs/render.cjs` verify and illustrate Stable.
- `tools/package-canary.cjs` builds the standalone preview. `canary/skills/`, `canary/hooks/` and the preview's manifests, one for each client, are packaged outputs. Follow the [preview maintenance steps](../canary/README.md#maintaining-the-preview) to rebuild them in place with `node tools/package-canary.cjs --write`, or to generate into a new directory and compare the package before anything is written. Resolve conflicts in the source and experiment, not by maintaining two copies of a common fix or silently dropping a feature.
- After a merge or a rebase, solve a conflict in the packaged copy with the same command: solve the root files, the profile and the patches first and `git add` them, and `canary/README.md` if it conflicts, since the command leaves it as it is and `git add canary` would stage its conflict markers. Then run it, and `git add canary`. It refuses a source that is still unmerged or holds a conflict marker, and an error in the middle of the write says that the copy may be incomplete ([the steps](../canary/README.md#solve-a-conflict-in-the-packaged-copy)).
- Run `node tools/package-canary.cjs --check` to detect drift. The [profile](../tools/canary/profile.json) selects the experiments and preview version. Follow the [Canary guide](../canary/README.md#refresh-a-channel) to regenerate the package.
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

For a change to neither runtime (no file under `skills/`, `hooks/` or `canary/`), one line is enough (e.g., `TOOLING / neither runtime / documentation; verify links and existing tests`). Remove secrets and private data.

For an experiment, agree on the hypothesis and success criteria, dogfood it in Canary, record observed feedback in the issue, and revise and repeat affected checks. Meeting the criteria makes it ready for a promotion decision, not approved for Stable. Record explicit acceptance of the selected scope or keep it in Canary; if withdrawn, follow recovery below.

## Develop and verify

1. **CORE:** For the shared resume bug, reproduce it in each affected channel. Fix the root script and its regression test (`tests/statecheck.test.cjs`). Regenerate Canary; confirm the fix is present and the experiments remain. Exercise resume and state preservation in both channels. Do not hold a critical Stable fix for an unrelated experiment: record any preview conflict and track its resolution; do not claim Canary is fixed until verified.
2. **EXPERIMENT:** For a bug in an experiment's card layout, edit the experiment that yields `canary/skills/hub/templates/dashboard.html`. Investigate in a candidate, then keep the fix in the packaging input. Do not ship a hand-edited snapshot that regeneration would erase. Check that the root dashboard is unchanged, add a preview regression check, and exercise narrow and wide layouts and both locales.
3. **Checks:** While you build, run the tests the change concerns. Run `node tools/test-changed.cjs` at the root right before the push, which picks the tests the change can break ([The full check runs once](../AGENTS.md#the-full-check-runs-once)); CI runs the whole suite. For channel identity and compaction isolation, run `node --test tests/canary.test.cjs`. Compare a fresh Canary candidate when shared behavior, experiment inputs or packaging change. Matching output proves reproducibility, not behavior. Record intermittent test failures and reproduction conditions, investigate them, and keep the assertions; a successful retry alone does not resolve a failure. A test that failed for load alone, in a file the change does not touch, and passes alone does not stop the push, and is still recorded and investigated.
4. **Real use:** Before the merge for a release, a promotion or a change to one of the five points in [AGENTS.md](../AGENTS.md#check), and for a new experiment that is not only seen, else at the next release, follow [Trying a change in a real hub](../tests/AGENTS.md#trying-a-change-in-a-real-hub). Load only the copy under test (root for Stable, `canary/` for Canary). Use equivalent but separate sandbox features for shared or promoted changes; for preview-only runtime changes, run Canary and check that Stable is unchanged. Reach affected clients, autonomy levels, approval boundaries, file links, layouts, compaction or resume as applicable. Record observed and untested cases.

The `sandbox` check compares each affected channel separately. Report the Stable run under `### Sandbox run` and the preview run under `### Canary sandbox run`, each with its own `Ran on: <full hash>` and observations. A change that needs no run before the merge needs neither part: it runs at the next release of its channel, and the line `Run at release: <reason>` may say what that run has to reach. A new experiment that is only seen has to say so with that line; any other new experiment runs before the merge. The preview part is not needed where every changed preview file is, byte for byte, the root file the pull request also changes, or takes the same change as that root file. One run may stand for several pull requests the hub ran together, each naming the others with `Ran with: #<number>`. See [AGENTS.md](../AGENTS.md#check) for exact paths, for which changes run before the merge, and for a release that names the runs of its pull requests in place of its own. A Canary release may leave to the Stable release's run the pull requests whose files both copies share, and names that run beside its own ([tests/AGENTS.md](../tests/AGENTS.md#the-lines-of-the-part)). Documentation-only TOOLING changes need the normal tests and required checks, not a live hub; packaging changes that affect runtime output need the corresponding real-use evidence. Do not bump either version in development pull requests.

## Promote a selected feature

1. Record explicit developer acceptance, scope, evidence and rollback. Branch from current `origin/main` under the [contribution rules](../CONTRIBUTING.md). Acceptance of one feature is not acceptance of another, permission to merge or a release decision.
2. Prepare a channel-neutral review diff. For a change to the dashboard page alone, review `skills/hub/templates/dashboard.html`, `skills/hub/references/dashboard.md`, `tests/dashboard-lang.test.cjs` and `tests/fixtures/dashboard-ko.json`. Leave the other experiments in Canary, and keep changes that depend on each other together until tests prove a safe split. Export the [selected review diff](../canary/README.md#review-a-promotion) with `node tools/package-canary.cjs --promotion <feature>`. Check the selected patch on the clean base with `git apply --check` before applying.
3. Apply the reviewed feature to the root and retire its experimental input. Regenerate Canary and confirm it matches the pre-promotion candidate from the same base, with unrelated experiments intact. Check Stable for unintended preview branding, invocation names, hub folders and compaction registries. Port tests and render Stable screenshots as required by [AGENTS.md](../AGENTS.md). Move the feature's name from the profile to `PROMOTED` in `tests/channel.cjs`: a test of what the feature does that asks `copies` for the copies to run, as the tests of the talk do through `tests/talk.cjs`, then runs Stable's copy beside the preview's, and that is what shows the moved code at work. Verify both a new Stable hub and an existing one on resume without replacing a live `state.js`.
4. Follow the normal issue, pull request, review and sandbox gates. A promotion runs before it merges, with one exception: it leaves the packaged preview as it was, changes no file that is always risky, its tests run both copies, and every pull request that changed its experiments ran them in the preview before its merge. Its `### Sandbox run` part then holds one line in place of a run, `Experiments ran: #<number>, #<number>`, and the `sandbox` check refuses the line where the history does not show such a run ([tests/AGENTS.md](../tests/AGENTS.md#the-lines-of-the-part)). Release Stable separately through [Releasing](../README.md#releasing). For Canary, regenerate from its independent version source and keep the manifest and skill version equal, following the [preview maintenance steps](../canary/README.md#maintaining-the-preview). The root manifest triggers the Stable release workflow; changing only the preview manifest does not.
5. Check each channel separately after publication. For Stable follow [Update](../README.md#update); for Canary follow its marketplace refresh instructions and use the preview-specific update notice, targeting `vera-canary@mco` rather than `vera@mco`. Reload or restart and invoke that channel. Compare `claude plugin list` or `codex plugin list` with the intended version of each package; the other channel must stay on its own version unless independently released.

## Recover or withdraw

Preserve active hub data. For a failed promotion, revert it through a new issue and pull request; restore the matching experiment input, tests and Stable screenshots. Regenerate and compare Canary, and repeat affected tests and sandbox cases. For a preview-only regression, withdraw or fix its input without changing Stable. If an affected version was published, ship a new corrective version of that channel rather than reusing a cached version. Follow the Canary README to stop or finish active preview hubs before uninstalling; never move a live hub between channels.
