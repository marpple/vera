# Vera Canary

A public, opt-in preview for testing features before they reach Stable. [The profile](../tools/canary/profile.json) names what it tests today; the dashboard tickets and the interactive walkthroughs it tested before are in Stable.
`to-top` puts a button at the bottom right of a long dashboard or walkthrough that leads back to the top, its edge filled as far as the page was scrolled.
`close-on-approve` counts three seconds down after you approve a round or a merge in the walkthrough page, then closes that tab, as Plannotator's page does; the hub has the approval before the count starts, and Escape or **Keep it open** keeps the tab.
`question-card` shows the id of a question once on its to-do card, on the stub, and starts the card's text with the question itself.
`explain-option` ends the answer buttons of a decision with **Not sure. Explain it more simply**: it chooses nothing, and the hub explains in the chat what is asked, what each option costs and why it recommends one, then the row takes your choice again.
`sent-ticket` shows an answer that is out as a punched ticket: the stub changes its tone and takes a mark (sent, a question to explain it, or saved but not told yet), and the answer stands in place of the options.
`header-now` fills the foot of the dashboard's header while there is no to-do: the item in progress, the next one to start and why it waits, and the worker slots in use.
`worker-actions` opens the waiting terminal when you hover over its ticket number for 400 ms. Click the number or use Enter or Space to open it immediately. Opening a terminal sends no answer. A verified Orca prompt can offer one-time approval or denial with a reason. Check the terminal if the command is incomplete or the decision is unconfirmed.
`rm-default` lets workers and independent reviewers choose in-scope deletions at every autonomy level. This can delete files outside the worktree without confirmation. Literal protections are limited. User rules, runtime checks and the stop list still apply.
`level-switch` makes the autonomy level in the dashboard's header a button: behind it, two bars per row show at which levels the hub asks you and at which it goes on, and a press on another level asks the hub to change to it; `high` takes a second press, and the hub changes the level as for the same words in the chat.
`idle-news` uses the time while there is no to-do. The ticket says in green that the hub is working on its own, but only while the page knows it: the sync runs, the hub is not late and an item is under way. Under it stand five stories to read: in English from each of three lists of Hacker News (Top, New and This week), in Korean the newest of [GeekNews](https://news.hada.io), with links to its popular and weekly pages. They leave the moment a to-do comes, which then takes no press for 0.8 seconds, so a press meant for a story never answers it. The sync asks the public search API `hn.algolia.com`, or for a Korean dashboard the feed that GeekNews publishes (`feeds.feedburner.com/geeknews-feed`), at most once an hour, and only while the dashboard is on your screen without a to-do. The hubs you run on one machine share that request: one sync fetches into your user's cache folder (`vera-canary-cache` in `XDG_CACHE_HOME`, else in `~/Library/Caches` on macOS, `%LOCALAPPDATA%` on Windows and `~/.cache` elsewhere), and the others copy from it. A story whose title you open is marked as read on every hub's dashboard and gives its place to the next unread one: the sync keeps its number, without title or address, as an empty file in that folder for thirty days, and it never leaves your machine. The folder holds titles and links of public stories and those numbers only, and you may delete it at any time; where a sync cannot write it, it fetches for its own page alone. It sends nothing of your project and calls no model. GeekNews forbids crawling by AI agents, so its popular and weekly lists are links and not lists in the page. `VERA_READING=0` turns all of it off, and **Hide** folds the list.
`code-bar` makes the dashboard's overall progress the bar code on the lower edge of the header's ticket, lit as far as the work went, in place of the slanted bar under it.

`hub-bot` gives the yellow stub of the dashboard's header a tenant: Claude Code's small creature, which lives there as in a room of its own and shows by what it does what the hub does. It thinks under a spinner and types at its laptop while the hub works, strolls, sits, tilts its head, jumps, stretches and naps while the hub waits for its workers, waves with a question mark while an answer of yours is awaited, runs and sweats while the hub is late, lies on its back when the hub does not answer, sleeps while the live sync is off, and cheers once all is merged. It chooses among these by itself every few seconds, walks around the percentage and never over it, climbs the stub's edges beside the digits turned a quarter, and stands still for who asked for less motion. The stub keeps its size at every width of the page, with a strip over the percentage and one under it that are the mascot's: the header's lines beside it shorten where they wrapped, except a sync line that holds a notice, such as an error.

`todo-refs` moves a to-do's pull request and walkthrough links out of its title into its stub, under the id and the kind, in the boxes the items of the work flow carry them in. Its title does not repeat the id, and every to-do has one look, none lit for standing first. The stub says by its colour what the to-do asks for: red for a problem, yellow for an approval, blue for a question, grey for a task of your own. The options stand in the frame of the field you write in, the box of each letter is a line that fills under the pointer (green for the one that approves, yellow for the hub's choice, a dashed grey for the one that asks to explain), and the field names its key as ⌘ + ↵.
`todo-options` lets no to-do offer one button alone. Beside the approval of a walkthrough or a merge, and beside "done" on a task of your own, stand a button that says not yet, one that asks the hub to explain, and a field for your own words. None of the three approves anything.
`todo-send` gives each to-do one **Send**. A press on an option chooses it and sends nothing; a second press clears it. Send, or Cmd+Enter (Ctrl+Enter), sends the option, your own words, or both as one answer. It stands at the right edge of the ticket, thin beside a chat and wider in a wide window, and under the card in a narrow one. An approval with words that object, ask for a change or ask to wait does not count: the hub asks again in the chat.
`page-marks` tidies signs on both pages: two corners on what opens a session, log lines as cards, an icon for the work flow, and a walkthrough page whose last section and narrow layout line up.

`keep-followups` keeps a review finding that did not block as a follow-up: the hub sends the worker none, after a PASS or with the blocking ones, unless you ask for the fix, so a passed review is not opened again for them. The walkthrough page counts as open only what blocks, says in one line how many it keeps, and the final report lists them.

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
3. Gather the merged changes of the preview into one release, since each release runs a hub of its own; a fix its users wait for is released alone. For a preview release, bump only the profile version and regenerate the package so the preview manifest and VERSION agree. Validate the marketplace and both installs in isolation; run a real preview hub in the sandbox and record its commit and limits in the PR, with each PR since the last preview release whose run was put off to this one and what this run reached of it. When every PR since the last preview release ran before its merge, the release needs no run of its own: name them under `### Canary sandbox run` on one line, `Each ran: #<number>, #<number>`. After merging, refresh mco and update only the preview. A stable release uses the [separate release procedure](../README.md#releasing). Neither channel automatically publishes the other.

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
