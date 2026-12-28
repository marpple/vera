# Vera Canary

A public, opt-in preview for testing features before they reach Stable. [The profile](../tools/canary/profile.json) names what it tests: `talk-approvals`, `talk-thread` and `talk-web`. Every earlier experiment is part of Stable, and [Vera's own guide](../README.md#more-that-the-pages-and-the-hub-do) says what each one does. Beyond its experiments the preview is Stable under its own names, with its own hub folders and its own version.

`talk-approvals` offers the talk under a ticket, which Stable has for a decision, on the ticket of an approval too: the work plan, a change before its commit at Very low, a change after its review (the walkthrough's ticket) and a merge. "Ask" on the stub opens it as on a decision, with first questions made for the kind of approval, and a line under its field says that a talk approves nothing. With the first question the sync tells the session what the approval is about, from the hub folder: the plan as `state.js` holds it, or the item's task spec, its last review, its walkthrough and its pull request's number and head. The approval stays what it was: the press on the ticket's own row, checked by the sync against the plan, the round, the head and the reviewed lines as before. That answer, and a note on the ticket ("not yet", their own words), names the talk's file, which the hub reads as material and never as an approval. A talk is about what the ticket shows: after another plan, another round or another head it starts anew, in a file of its own. So an approval's talk has a file for each thing it was about, named with the first eight digits of that talk's key (`talks/walk.<item>.<8 hex>.md`, `talks/merge.<item>.<8 hex>.md`, `talks/PLAN.<8 hex>.md`, `talks/CODE-<item>.<8 hex>.md`), the earlier ones stay in the hub folder, and an answer keeps naming the talk it was sent with. A decision's talk stays `talks/<id>.md`, as in Stable. An approval sent from the walkthrough page names no talk.

`talk-thread` lets the talk under a decision go on from the talk under the decision it follows from. The hub names that decision in the new one's `from`, a field of `state.js` that only the preview has, when the first one's answer opened the second question. The first question under the new ticket then starts its session as a fork of the first talk's session (`claude --resume <id> --fork-session`), over the same snapshot and on the same model: the session knows what was said, the developer does not explain twice, and a line under the talk's field says which talk it goes on from. The first talk is only read: its session keeps its own id and gets no turn of the new talk, and `talks/<id>.md` and its record stay byte for byte. The new talk's file names the one it goes on from, for the hub to read both as material. The first talk is found by that decision's id alone: the last talk stored for it that has a session and an answered question (`talks/<id>.json`; of the plan the one asked in last). So it is found also after the decision was answered and is no longer open, and after the hub shortened its text or dropped its options. Where the first decision has no such talk, or its session cannot be found (another machine, a cleared cache), the new talk starts from nothing as any other.

`talk-web` lets the talk's session look things up on the web, and only when the developer turned it on: `VERA_TALK_WEB=1` in the environment the sync starts in. It is off by default, because a session that has read private code could put it into a query. With the variable set, a talk that begins has Claude Code's web search and web fetch beside its three reading tools, and its instructions say what they are for: public documentation alone, and never code, the name of a person, a secret, or a path or a name of this project in a query or an address. A line under the talk's field says that web lookups are on, the answer shows each lookup while it is made, and the talk's file lists them for the hub, which is told never to set the variable itself. A talk that began without the web keeps none, and so does a talk that goes on from one. A shell stays out in either case, because even read-only git commands can write files.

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
2. Run `node tools/package-canary.cjs candidate` from the repository root into a new directory. Compare `git diff --no-index canary candidate` (the README is copied unchanged). Reconcile conflicts at the source; do not drop a patch silently. Replace the generated trees, including removals, only after review. Keep the README. Run `node tools/package-canary.cjs --check` and `node --test`. The check compares the full generated file inventory and contents. It does not update installed copies.
3. Gather the merged changes of the preview into one release, since each release runs a hub of its own; a fix its users wait for is released alone. For a preview release, bump only the profile version and regenerate the package so the preview manifest and VERSION agree. Validate the marketplace and both installs in isolation; run a real preview hub in the sandbox and record its commit and limits in the PR, with each PR since the last preview release whose run was put off to this one and what this run reached of it. A run on a commit whose packaged preview differs from the release's only in the version counts as that run: its `Ran on:` line names that commit. Open what each experiment put off to this release draws, in both languages and in a narrow window, while the hub works, waits for the developer and is closed, press its controls, and reach what its `Run at release:` line names. The release waits until a run has reached all of it. When every PR since the last preview release ran before its merge, the release needs no run of its own: name them under `### Canary sandbox run` on one line, `Each ran: #<number>, #<number>`. After merging, refresh mco and update only the preview. A stable release uses the [separate release procedure](../README.md#releasing). Neither channel automatically publishes the other.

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

After review, apply the selected patch in the promotion branch. Remove the corresponding profile entries and patch files in the same PR. Regenerate and verify that the preview remains unchanged. Port the relevant behavior tests, update channel-specific assertions and render the docs for visible changes. Check an existing stable hub on resume and a new one in the sandbox. Require the normal CI and sandbox evidence before merging. Publish stable only through a subsequent version-only release PR.

For rollback, stop affected runs, preserve state and revert the promotion through a reviewed PR, restoring its profile and tests. If already published, ship a new corrective version rather than reusing a cached version. A preview-only regression can be reverted and reissued independently.
