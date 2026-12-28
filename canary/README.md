# Vera Canary

A public, opt-in preview for testing features before they reach Stable. [The profile](../tools/canary/profile.json) names what it tests. Every experiment the preview held before is part of Stable, and [Vera's own guide](../README.md#more-that-the-pages-and-the-hub-do) says what each one does. But for the ones below, the preview is Stable under its own names, with its own hub folders and its own version.

`doc-page` gives the hub's documents a page. On the dashboard, the task spec of a card, the feature spec and the worker protocol are links to Markdown files, which a browser shows as bare text. In the preview each of them opens `doc.html`, which draws the file in the design of the other two pages: a ticket that says which document it is and leads on to the item's card, walkthrough and pull request, then one strip per section, with lists, tables and coloured code. On a task spec's page the protocol at its end, the same text in every spec, is one line that links it. A page opened from disk cannot read a Markdown file, so the sync keeps a copy of each one in the hub folder's `md/`, written again when the file changes.

`walk-focus` has the walkthrough page put what the developer has to judge before what is proven. Its first section opens with the areas of risk the pull request touches, each a link to the guards, and a row there names the first three of what it counts: the promises without a test, the review notes that did not block. Those notes are "set aside", a word of their own beside the worker's follow-ups, and the row says that the hub lists them in its final report and that the developer may ask for one to be fixed now: where the page takes a request, each note has the button for it, which opens the request with the note written in it. A note about the walkthrough's own text is told apart, since nobody takes it up after the merge. The heading counts only what is to check. A promise with more than three tests shows their count and keeps in sight the ones no break confirmed, each design decision is one line that opens, the files no chapter explains stand behind one line, which a link into it opens and which stays as the developer leaves it, and an edge case of the flow is one line beside the path, which the yellow line passes; its steps show under a pointer, and always where there is none, as on a touch screen. The guide's code has one column of line numbers.

Under `walk-focus` the page's answers (a question, a request for changes, the approval) stand in a bar fixed at the foot of the window, in reach wherever the page is scrolled, beside how much of the guide was read, what is still to check and how many requests wait for the hub. A question or a request is written in a sheet that rises from that foot and leaves the page behind it to read and to scroll: two tabs over one field, a line that says what follows, a choice between the whole pull request and the section in view, the count of the characters the sync takes, and one button that says where the words go. Each place keeps the words of a sheet that was closed, and the section chosen for them, until they are sent; that section is then offered by its name, beside the one in view. The approval is a ticket in the same sheet: the round, its commit and the changed lines, the sentences the approval carries, and how many chapters were read and how much is still to check, each a link to its section. It holds nothing back, and the approval the hub gets is the same. The count that follows an approval stops when the page behind it is used, with a click, the wheel or a finger.

`flow-summary` lets the developer summarize the dashboard's work flow. A button in the band of each lane summarizes that lane, and one beside the line that heads the section summarizes all of them. A summarized lane draws a short row for each card in place of the card: the icon of its state, the id and the title, the eight checkpoints as dots and the pull request's number, and under them one sentence of where the item stands (why it is held, what its worker says while it builds the item, what the hub wrote about it, what was done so far, or what must finish first) with the card's pills. A merged item keeps the first line alone. A press on a row, or on any link to a card of a summarized lane, shows that lane in full again and goes to the card. Every lane starts in full, and the choice is the page's own: it holds through each redraw and ends with the tab.

`hub-plan` redraws the foot of the HUB card on the dashboard. Stable shows its four parts (the last entry of the log, the items that occupy a place, what comes next, what comes later) as boxes that wrap by width, mostly two by two. In the preview they are rows in the order of time: the labels in one column, the ids and the time of the last entry in a second, the words in a third. An item that occupies a place has its title beside its id. The count of places moves from the corner of the foot onto the card's stub, under "HUB": how many are taken of how many, and a box for each.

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
3. Gather the merged changes of the preview into one release, since each release runs a hub of its own; a fix its users wait for is released alone. For a preview release, bump only the profile version and regenerate the package so the preview manifest and VERSION agree. Validate the marketplace and both installs in isolation; run a real preview hub in the sandbox and record its commit and limits in the PR, with each PR since the last preview release whose run was put off to this one and what this run reached of it. Open what each experiment put off to this release draws, in both languages and in a narrow window, while the hub works, waits for the developer and is closed, press its controls, and reach what its `Run at release:` line names. The release waits until a run has reached all of it. When every PR since the last preview release ran before its merge, the release needs no run of its own: name them under `### Canary sandbox run` on one line, `Each ran: #<number>, #<number>`. After merging, refresh mco and update only the preview. A stable release uses the [separate release procedure](../README.md#releasing). Neither channel automatically publishes the other.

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
