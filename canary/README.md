# Vera Canary

A public, opt-in preview for testing features before they reach Stable. [The profile](../tools/canary/profile.json) names what it tests. Every experiment the preview held before is part of Stable, and [Vera's own guide](../README.md#more-that-the-pages-and-the-hub-do) says what each one does. But for the two below, the preview is Stable under its own names, with its own hub folders and its own version.

`view-settings` lets the developer choose on the dashboard how much moves and how the page is laid out. A button at the right of the header opens two rows. **Motion**: *Full* is the page as before, *Some* moves only what waits for the developer and the mascot, *None* nothing. A system that asks for less motion gets none, whatever is chosen. **View**: *At a glance* shows the most on one screen, with a line for each item and two columns from 1320px on; *Regular*, the first one, is the page as before, with this button in its header; *Roomy* gives the question the width of its card and each choice a button of its own; *Large* has the largest words and large choice buttons side by side, with the field under them. A choice holds at once, for every hub whose dashboard is opened as a file in that browser: one that is open in another tab follows without a reload, and keeps a text that is being typed, the focus and its place on the screen. It is kept in that browser alone: the hub does not see it, and what an answer sends is the same in every view. In every view, a window narrower than 360px scrolls sideways.

`fold-sections` folds a section of the dashboard to one line. The strip at the left of each section is a button for it, with the mouse, Enter or Space, and a folded section keeps its sign, its name, its number and its mark there. Beside it stands what tells whether it must be opened: how many to-dos wait and which, the stages that hold work, the lanes and the checkpoints with their counts, in columns that are the same in every section, and under them, in a row of its own, what runs now, the newest decision or the newest log line. What waits for the developer stays red in that line, a decision of the hub's own that they have not confirmed and the session of a closing hub that they must keep open included. A link to something in a folded section unfolds it, and so does an answer that is refused. For 0.8 seconds after a fold or an unfold the strips and what has just unfolded take no press, so that the second click of a double click answers nothing. With two to-dos or more, the strip of the to-dos lists them, a chip for each in the colour of its card: a press goes to that to-do, and from the keyboard on into it, the one in view is lit, one whose answer is out is struck through, and a list longer than the window fades where it goes on. It builds on `view-settings`, whose settings have a third row, **Sections**: *Unfold all*, and *Fold all*, which leaves the to-dos open. Folding is the developer's own press, so it moves under *Some* too. Every section is unfolded at first, and the reset unfolds them all. *Fold all*, *Unfold all* and the reset hold for every hub, as the choice of motion and view does. A section folded or unfolded by itself stays so in its own hub alone, by the address of the page, until the next of the three in any hub. All of it is kept in that browser alone.

Installing or updating `vera@mco` does not enable this plugin. Use a new session and a separate worktree.
Never run both channels on the same feature. Canary is not an access-controlled beta.

Once the marketplace change lands, refresh your existing mco marketplace and install only if you want the preview:

| Client | Refresh | Install | Invoke |
| --- | --- | --- | --- |
| Claude Code | `claude plugin marketplace update mco` | `claude plugin install vera-canary@mco` | `/vera-canary:hub` |
| Codex | `codex plugin marketplace upgrade mco` | `codex plugin add vera-canary@mco` | `$vera-canary:hub` |

Look for VERA CANARY above the dashboard and walkthrough. Ask a question at low or medium and follow the answer back to the cited line. While the sync runs, the dashboard's to-dos carry their answers as options: choose one and press **Send**. That press is your answer to the hub, a merge approval included, so the hub does not ask again in the chat. A decision about an irreversible data change, spending money, or secrets and permission scopes is still answered in the chat. When a newer preview is out, the dashboard shows its version beside its own: press it, then **Update now**, and the hub finishes the step it is on, updates, and goes on in a new session. `VERA_UPDATE_CHECK=0` turns that lookup off, as it does the one at a hub's start.

Canary keeps its hubs in `_hub-canary` and registers them in `vera-canary-hubs`. Finish or stop those runs with Canary before uninstalling it. Do not move a run between channels. Uninstall with `claude plugin uninstall vera-canary@mco` or `codex plugin remove vera-canary@mco`; keep the mco marketplace and stable plugin. Restart the session.

## Maintaining the preview

The installed package is self-contained. Its shared source is the root `skills/hub`, `hooks`, license and plugin metadata. The preview version and selected experiments live in [the profile](../tools/canary/profile.json); local patches apply before the packager adds channel identity. No historical commit or sibling plugin is needed. This README is maintained by hand.

### Refresh a channel

1. Start from a clean checkout. Change a shared rule or fix in the root source once. For a preview experiment, edit the relevant feature patch instead. To reconstruct a patch, apply it in a disposable clean checkout, edit the resulting files and save `git diff -- skills/hub` there. Never derive patches from installed files. Keep patches independent and review the entire diff, especially shared protocol changes.
2. Run `node tools/package-canary.cjs --write` from the repository root, and review what it changed under `canary/`. It builds the package in a temporary folder and touches `canary/` only once the whole build succeeded: it replaces, adds and removes files until the folder holds the generated files and this README, and names them in one line. A file of your own under `canary/` goes too. To look before anything is written, run `node tools/package-canary.cjs candidate` into a new directory and compare `git diff --no-index canary candidate` (the README is copied unchanged). Reconcile conflicts at the source; do not drop a patch silently. Run `node tools/package-canary.cjs --check` and `node --test`. The check compares the full generated file inventory and contents. It does not update installed copies.
3. Gather the merged changes of the preview into one release, since each release runs a hub of its own; a fix its users wait for is released alone. For a preview release, bump only the profile version and regenerate the package so the preview manifest and VERSION agree. Validate the marketplace and both installs in isolation; run a real preview hub in the sandbox and record its commit and limits in the PR, with each PR since the last preview release whose run was put off to this one and what this run reached of it. A run on a commit whose packaged preview differs from the release's only in the version counts as that run: its `Ran on:` line names that commit. Open what each experiment put off to this release draws, in both languages and in a narrow window, while the hub works, waits for the developer and is closed, press its controls, and reach what its `Run at release:` line names. The release waits until a run has reached all of it. When every PR since the last preview release ran before its merge, the release needs no run of its own: name them under `### Canary sandbox run` on one line, `Each ran: #<number>, #<number>`. After merging, refresh mco and update only the preview. A stable release uses the [separate release procedure](../README.md#releasing). Neither channel automatically publishes the other.

### Solve a conflict in the packaged copy

Never solve a conflict in a generated file by hand. Solve the root files, the profile and the patches first and `git add` them, and this README if it conflicts, since the command leaves it as it is. Then run `node tools/package-canary.cjs --write`, which rebuilds every conflicted file of the copy, and `git add canary`. While a source is unmerged or holds a conflict marker, or a patch does not apply, the command names it and writes nothing.

### Review a promotion

Collect the preview version, exact commit, client, autonomy level, expected and observed behavior, and remaining gaps. Do not publish private project data. Check narrow and wide layouts, real file links, questions and answers, approval boundaries at each level, and resume after compaction. Get explicit developer approval for the selected features. Do not move live hub folders between channels.

On a clean branch from current main, after opening an issue, select only the approved features. These commands print a review diff and check applicability; they do not edit stable.

```sh
review=$(mktemp)
node tools/package-canary.cjs --promotion <feature> > "$review"
git apply --stat "$review"
git apply --check "$review"
```

`<feature>` is a name the profile lists. Pass several names for a combined review. If only part of a feature is ready, split its patch and tests first.

After review, apply the selected patch in the promotion branch. Remove the corresponding profile entries and patch files in the same PR. Regenerate and verify that the preview remains unchanged. Port the relevant behavior tests, update channel-specific assertions and render the docs for visible changes. Check an existing stable hub on resume and a new one in the sandbox, and require the normal CI and sandbox evidence before merging. That run is not needed when the preview stays byte for byte as it was, no file that is always risky changes, the tests of the feature run both copies, and each pull request that changed the experiment ran it in the preview before its merge: name them under `### Sandbox run` on one line, `Experiments ran: #<number>, #<number>`. The check refuses the line for an experiment whose run was put off to a release. Publish stable only through a subsequent version-only release PR.

For rollback, stop affected runs, preserve state and revert the promotion through a reviewed PR, restoring its profile and tests. If already published, ship a new corrective version rather than reusing a cached version. A preview-only regression can be reverted and reissued independently.
