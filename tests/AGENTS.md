# tests

**Parent context:** `../AGENTS.md`
**Generated:** 2026-11-24 · **Updated:** 2026-12-19

## Purpose

The whole check for this repo: `node --test` from the root runs every file here on Node's built-in test runner. There is no build, no package, and no test framework. Two kinds of test live side by side: tests that read the instruction text and the manifests, and tests that run the scripts and the page scripts.

## Key Files

| File | Description |
|------|-------------|
| `agents-md.test.cjs` | The root `AGENTS.md` and the directory guides: the paths they name exist, and they name the check command and CI's Node versions |
| `repo-setup.test.cjs` | The issue forms, the pull request template, the rulesets on record, the workflows, the sandbox rule in the rule documents, and the Language rule |
| `sandboxcheck.test.cjs` | `.github/scripts/sandboxcheck.cjs` (git 2.40 or newer), in a temp repo: a pull request that changes neither runtime passes; each affected channel fails without its own sandbox section, with the part only in a comment or a code block, without a full `Ran on:` hash, with nothing said of the run, or naming a commit that cannot be found, shares no history, conflicts, or differs (a line moved, spaces, a mode, a link, a binary file); it passes naming one whose change replays to the head's files, after a clean rebase, a merge of `main`, a rename, delete, or add on `main`, or a run on a newer `main`; a release passes only on a run of its head's files; the body comes from the event file; a named commit or the head is fetched from `origin` |
| `canary-answers.test.cjs` | The preview's answers from the dashboard: `POST /answer` on the packaged `sync.cjs`, the `answers/` inbox with `--feedback` and `--answered`, a notice Orca refused is sent again until it goes through, a plan or a round that changed since the click is stale, and the page's controls in both locales; Stable has none |
| `canary-walkthrough.test.cjs` | The preview's walkthrough: what its `walkcheck.cjs` asks of the code guide, the spec titles and the `terms`, what the page draws from them in both locales and for a round without them, the colour library and its licence, and the preview's own template copy lists |
| `canary.test.cjs` | Opt-in marketplace entries, preview identity and compaction isolation between channels, and the preview's own behaviour: which walkthrough page requests its sync lists in `live.js`, and how its dashboard labels them; and its two pages offer a merge by the newest run of each check |
| `manifests.test.cjs` | `.claude-plugin/marketplace.json` and `plugin.json`, the license, and the Codex interface file |
| `readme.test.cjs` | `README.md`: every install, update, and uninstall command, the release steps, links, no Hangul, and the High cell of the level table claims no refusal that no rule `allow.cjs` writes makes |
| `skill-text.test.cjs` | The hub instructions: every path and every `SKILL.md` or `start.md` step they name exists, nothing holds only on one machine, the language rules stay |
| `save-work.test.cjs` | The commands the instructions give to save, set aside, and bring back uncommitted work (protocol rules 2, 4, and 14, the task part, and step 3 of `cleanup.md`), taken out of the text and run in a temp repo: the tree they give back is identical under every setting of `GIT_SETTINGS`, alone and all together; a patch that cannot be written leaves the work where it is, and a second run does not empty the patch; the recovery touches no other file, worktree, or stash; the cleanup finds a new file and leaves the allow list files out, ignored or not |
| `size-budget.test.cjs` | The size ceiling of the instruction text: `SKILL.md` and the largest reference in bytes, the longest line in characters, and the lines over 1,500 characters, all counted with `\r` removed and held with `<=`, so a pull request that only cuts edits no number; a copy of `SKILL.md` or a reference made larger, or given a line over 1,500 characters, fails with a message that says to move text to a reference, to put a new sentence in a paragraph or bullet of its own, or to raise the number in the same pull request with the reason under `## What` |
| `template-copies.test.cjs` | The four template copy lists match the `templates` folder |
| `worker-model.test.cjs` | The instructions name no model, and the model rule in `worker-model.md` stays; a new worker of an item starts with no approval and no review of the old worker's code, also when the session is cut off in the middle, its rounds go on, it starts from `main` once its parent merged, and each channel's dashboard then asks for the new walkthrough |
| `resume-protocol.test.cjs` | `protocolhash.cjs` and the resume step that sends a changed protocol to live workers |
| `claude-app.test.cjs` | The Claude desktop app runtime: preflight, `sync.cjs` reading transcripts, and `sync.cjs --wait` |
| `preflight.test.cjs` | `preflight.cjs`: one `ok:` line, or a `missing:` line per missing prerequisite, the cause when the hub's own `gh` account cannot do its work, no stop for another account or host, the oldest git, and what it says inside Codex's sandbox and in a Codex session whose commands lack `ORCA_TERMINAL_HANDLE` |
| `latest.test.cjs` | `latest.cjs`, against a local server standing in for `main`: one `update:` line with the commands for a Claude Code, Codex, or `npx skills` install when a newer version is out; nothing, exit 0, when the copy is current or ahead, the lookup fails or times out, or `VERA_UPDATE_CHECK=0`, which makes no request |
| `specreview.test.cjs` | `specreview.cjs`, with a fake `plannotator`: `skipped:` without it; one detached `annotate` of `spec.md`, gated, into `r<n>.json`, with no browser of its own, and its address again rather than a second page; `read` gives each decision with the developer's words, waits for one still on its way, and leaves a page with no decision open; a changed `spec.md` opens the next round; no decision is lost to an exit asked at the same moment; a page is ended through its own exit or a signal, and never a process that is not the round's; and all of it without `ps` |
| `approval.test.cjs` | `approval.cjs`, with a fake `plannotator` and a fake `orca`: `skipped:` without Plannotator; rounds of its own for each key; an approval counts only while the file holds the text the page showed; a decision or a closed page wakes the hub once, and a page the hub ended does not; the stages of a project open from a folder that `findhub.cjs` offers to nobody; `void` takes a decision back; `stop` ends every open page. Also what `approvals.md` and the steps that point to it say: asked once, what opens where, and what never does |
| `codex.test.cjs` | `codex.md` and the steps that point to it: a hub in Codex asks in Codex's own prompt, one question in each call, starts a reviewer without its conversation, hears the verdict, starts nothing with `&`, and takes its terminal's handle from the preflight alone; and the README's Codex setup |
| `codereview.test.cjs` | `codereview.cjs`, with a fake `plannotator` and a fake `orca`: it shows the uncommitted change and records it as a git tree; only an approval of that tree gives `commit:`; a change after it was shown, notes, and a closed page do not; `check` names each commit nobody approved and a clean rebase keeps the approvals; `void` takes an approval back; a decision wakes the hub on Orca, also from a page the hub took for closed; the chat path keeps the same record; the user's git settings change none of its answers |
| `allow.test.cjs` | `allow.cjs`: the rules written into a worker's worktree, and their removal |
| `diffhash.test.cjs` | `diffhash.cjs`: the changed-lines hash across rebases, edits, and file kinds |
| `walkcheck.test.cjs` | `walkcheck.cjs`: a walkthrough data file checked against the committed head, with the same answer and the same diff file whatever the user's git settings are |
| `statefile.test.cjs` | `statefile.cjs`: `run` gives the file's `window` as plain data, hands the file no object of the process, and ends at the timeout when the file loops, in its code, its promise jobs, a `toJSON`, or a getter, and is not hung by a global setter named `thrown`; `topFields` runs nothing and gives the plain values the page would read, the later of two keys included, and leaves a key out when a later entry for it is a getter, a setter, a method, a spread, a computed key, or an escaped name; `trimlog.cjs` and `archive.cjs` refuse one file with the same words; no other script under `scripts/` requires `node:vm` |
| `trimlog.test.cjs` | `trimlog.cjs`: only the tail of the log leaves `state.js`, a second run changes nothing, and it refuses when it cannot be sure |
| `statecheck.test.cjs` | `statecheck.cjs`: the template's sample passes, and so does the stub `archive.cjs` leaves; a `state.js` that `node --check` accepts is refused for a mistyped status, a string `closed`, a wrong `tone`, and an id used twice; each problem is one line that names the item and the field; a file without `v: 2` is only run and never saved; one that does not run, sets nothing, or never returns is refused within the timeout; a pass saves `state.js` as `state.good.js` and a refusal leaves the copies; a slip that passed is still in an older copy; an item past `todo` that left both files is refused until `--gone` names it, a `todo` one only warns, and an id only `archive.js` holds is known; a copy of another run refuses nothing; each warning is one line after the first and changes neither it nor the exit code, a field that emptied since the copy warns once, unless it is a review or an approval of an item whose workers are all cleaned up, a warning the copy had is printed again only with `--resume`, and the hook-read warning catches a value written as an expression, a quote inside a regular expression, and a file that does not start with the assignment; a lane that is not an object beside a copy of the same run is refused, not a crash; no id or value forges a line, every line reaches a pipe, and a reader that closes the pipe early changes neither the exit code nor stderr; a copy dated ahead of the clock ends its generation, and an unchanged `--resume` only moves its time back; nothing but the copies is written in the hub folder, through a temp file; and the header quotes the no-`v: 2` line whole |
| `archive.test.cjs` | `archive.cjs`: exactly the merged items' fields, their answered decisions, and the done worker rows leave `state.js`, a second run changes nothing, a field set on a stub wins, it refuses when it cannot be sure, the dashboard and walkthrough pages draw the same before and after, and `sync.cjs` still reads a moved worker row |
| `staging-text.test.cjs` | The staging rules: when a project is cut into stages, the project file's form, that the hub never starts the next stage itself, that a stage is offered only when no feature was discussed, and that the close reads staging.md before the report and saves report.md |
| `handover.test.cjs` | The handover rules: who hands over and when, what `spec.md` carries, the launch and its check, that one session takes the hub, a handover cut short, one hub session at a time, and the tree after a resume from another workspace |
| `verdict.test.cjs` | `verdict.cjs`: the verdict form it accepts, the round it records without losing earlier rounds or fixes, the message for the worker, and the PR comment that names no hub, worktree, or home folder of the developer |
| `mergecheck.test.cjs` | `mergecheck.cjs`, with a fake `gh` and a local origin: `ok:` only for a `ready` item whose pushed head holds the reviewed lines; the head comes from git, never from `state.js`; a refusal that `state.js` alone gives asks neither git nor `gh`; a changed line, a conflict, a check that failed or still runs, a pull request that differs from `state.js`, and at `very-low` a commit nobody approved refuse, and a base update GitHub made does not; a check counts by its newest run, with one answer from `mergecheck.cjs`, `checkswait.cjs`, and both channels' `sync.cjs`; an item or an open PR built on the branch, directly or not, is a note; the `merge:` line only with `--for-merge`, last, with the method asked for and `--admin` only when passed, and none while `BEHIND`, a blocking review or state, or a child without its head holds it back; `cannot check:` with exit 2 when `gh`, git, or `state.js` does not answer, when a call hangs past the timeout, when `codereview.cjs check` fails, and for `UNKNOWN`; nothing is written in the hub folder but `codereview.cjs`'s object store |
| `held-rebase.test.cjs` | A stacked child that waits in `review` or `walk` while its parent is rebased, squash-merged, or both, on real branches in both channels, with the commands taken out of the instruction text: its hash, the reviewer's diff, `walkcheck.cjs`, and `codereview.cjs check` hold at the answer and after the held rebase; a conflict resolved in that rebase gives another hash; and the dashboard asks for its merge once it is ready |
| `checkswait.test.cjs` | `checkswait.cjs`, with a fake `gh` that gives one answer per call: an `UNKNOWN` state, an empty rollup, and a check with no conclusion are asked again; `ok:` names the head and the state once all concluded in two answers in a row; `--after` waits past the old head; the newest entry of a check counts, and of two that started together the one that did not pass; `behind:` runs no update; `failed:` names the checks whose newest entry did not pass; `waiting:` with exit 3 at the timeout, each open check with its status; `cannot check:` with exit 2 when `gh` hangs, fails, or prints no JSON; a name cannot forge a line; nothing is written and `gh` runs only `pr view`; and `merging.md` starts it after `gh pr update-branch` and, counting from the log, stops on the item 60 minutes after the update or at a second `cannot check:` in a row |
| `sync-loop.test.cjs` | `sync.cjs` as a loop: the pid guard, a missing `state.js`, `closed: true`, the page server and its `POST /focus` request, its line in `vera-hubs`, what `live.js` keeps when `gh` fails, `--start`, whose loop outlives the command that started it, and `--stop`, which ends only this hub's sync and returns once it has ended |
| `findhub.test.cjs` | `findhub.cjs`: a hub root that does not exist, an empty one, and one with only closed hubs print the `none:` line and exit 0; each kind is one line with its path, in a fixed order (`open:`, `saved:`, `prepared:`, `unreadable:`, `project:`, `past-project:`), and closed hubs are only counted; a `state.js` that would write a file or never return is read as text and never run; a file that cannot be read as data is `unreadable:` with the reason, never open or closed; names with spaces; a name cannot forge a line; nothing is written; the usage and a root that is not a folder exit 2; every line reaches a pipe; and the instructions run it wherever they listed hub folders or project files, with no glob left |
| `compacted.test.cjs` | `compacted.cjs` and `hooks/hooks.json`: after a compaction, each open hub of the session's repo folder is named and reminded of "After a compaction", and nothing is written; a listed `state.js` is read as data and never run, so one that would write a file writes none, and one that queues promise jobs forever or does not parse still names its hub; anywhere else, and without `statefile.cjs`, nothing is printed |
| `helpers.cjs` | Not a test: what the tests that run another process share, the fake `plannotator` included. `until(what, fn, ms)` waits for a state that process must reach and names it when the time runs out; `sleep`; `gitLab(t)` is a temp repo with uncommitted work of every kind and a git that reads only the settings a test gives it, from `GIT_SETTINGS`; `ROLLUPS`, the checks of a commit as GitHub lists them with what each counts as, and `livePrs`, what a `sync.cjs` writes into `live.js` for them |
| `sync-notes.test.cjs` | `sync.cjs` as a module: the notes it takes from worker messages |
| `dashboard-lang.test.cjs` | `dashboard.html` renders its labels in the language `state.js` names |
| `walkthrough-lang.test.cjs` | `walkthrough.html` renders its labels in the language `state.js` names |

## Subdirectories

| Directory | Purpose |
|-----------|---------|
| `fixtures/` | Expected Korean renderings of the two pages (`dashboard-ko.json`, `walkthrough-ko.json`), compared by the two `-lang` tests |

## For AI Agents

### Working In This Directory

- A test that quotes a sentence fails when the sentence is reworded. Change the test in the same pull request and say why in its body; do not loosen the quote to make it pass.
- A new rule in the instructions gets a test that reads it; a new script gets tests that run it.
- A test that needs a repo or a hub folder builds one in a temp folder and removes it; none writes into this repo or reads the machine's own settings.
- The fixtures are the Korean locale on purpose. Regenerate one only when the page's Korean labels change.
- When you add or remove a test file, update the table above: `agents-md.test.cjs` compares it with this folder.

### Testing Requirements

```sh
node --test
```

Every test must pass on Node 18 and on Node 26, which is what CI runs on Linux. CI also runs them on macOS with Node 26. To run one file: `node --test tests/<name>.test.cjs`.

### Common Patterns

- Files are CommonJS and use only Node's built-in modules and `helpers.cjs` of this folder.
- A file opens with a comment that says what it keeps true.
- Scripts are tested by running them as a child process and reading what they print and how they exit.
- A test that must see another process reach a state waits for that state with `until` from `helpers.cjs`: a file is written or removed, a pid is recorded, a process ends. A fixed sleep stays only where the test asserts that nothing happened, or needs the time itself to pass.
- The page scripts run in `node:vm` with a small `document` stub: no browser.

## Dependencies

### Internal

- Everything under `skills/hub/`, the manifests in `.claude-plugin/`, `README.md`, and `AGENTS.md`.

### External

- Node 18 or newer and `git`. No packages.

## Manual Notes

Notes under this heading are written by people and kept when this file is regenerated.

### Trying a change in a real hub

`node --test` reads the text and runs the scripts, but cannot show what a hub does with them: a worker's command that meets a permission prompt, a question asked before the step that records its answer, a compaction, a resume, a stage that closes and the next one that starts, a review that goes several rounds. So every pull request that changes a file under `skills/` or `hooks/`, a release pull request included, runs a real hub before it merges, and the `sandbox` check holds the merge until its body says so (`AGENTS.md`, "Check"). Ask the hub for a feature that makes it reach what the change touches; for a change to a long session, reach that case.

`marpple/vera-sandbox` exists for this. It is a private repo for maintainers: a small notes CLI in plain Node with its own CI and its own `AGENTS.md`, where a hub can start real workers, open real pull requests, and merge them. Nothing in it is used anywhere else, so ask the hub for any feature of the notes CLI that is large enough for the case you want to see.

- **Load only the copy under test.** With the installed plugin on as well, you cannot tell which hub runs. In your clone of the sandbox, turn the install off with `"enabledPlugins": { "vera@mco": false }` in `.claude/settings.local.json`, and start Claude Code there with `--plugin-dir <your vera worktree>`. A hub that hands over opens another session, and `--plugin-dir` does not reach it (`Unknown command: /vera:hub`). To test that, link `skills/hub` of your vera worktree as `.claude/skills/hub` in the sandbox workspace and invoke `/hub` there: every session opened in that workspace then runs the copy under test, without the plugin's hooks. To check a release as users get it, turn the install on again and leave `--plugin-dir` out.
- **In Codex.** A change to `codex.md`, or to a step that Codex does in another way, runs in a hub whose own session is Codex. Give it a `CODEX_HOME` of its own with a login, and install the copy under test there: `codex plugin marketplace add <your vera worktree>`, then `codex plugin add vera@mco` and `codex features enable default_mode_request_user_input`. Lighter, without the plugin and its hook: link the copy's `skills/hub` as `.agents/skills/hub` in the sandbox clone, start Codex with `-c features.default_mode_request_user_input=true`, and remove the link afterwards. Start Codex in an Orca terminal with that `CODEX_HOME`, trust the plugin's hook when it asks, and invoke `$vera:hub`.
- **Bring a compaction on early.** Start the session with `CLAUDE_AUTOCOMPACT_PCT_OVERRIDE=<percent>` to make Claude Code compact at a smaller share of the context window, so a hub with two or three pull requests reaches an automatic compaction.
- **Say what you saw.** Under `## Verification` in the pull request, write a `### Sandbox run` part. Its first line is `Ran on: <full hash>`, the commit of this pull request that the copy under test held; then come the hub's steps and what it printed, and plainly which cases you did not reach. One hub may run the commits of several pull requests together: each pull request names its own commit. Push that commit before you name it, since the check fetches it. The check compares that commit's changes under `skills/` and `hooks/` with the pull request's, and a clean rebase keeps them equal, so only a change made after the run needs a new run; add its `Ran on:` line and keep the old one.
- **Canary.** For changes to `canary/skills/`, `canary/hooks/` or `canary/.claude-plugin/plugin.json`, run the packaged preview separately and report it under `### Canary sandbox run` with the same format. A change to both runtimes needs both sections, including for releases. Disable both installed plugins in the sandbox workspace and link the candidate’s `canary/skills/hub` instead of the root skill. Use a separate worktree and slug. The check compares commits within each channel, not across channels.
- **A release.** Run the hub from the release branch as it will merge, linked as above, with a feature that reaches what changed since the last release. Its `Ran on:` names the release pull request's head.
- **Leave it clean.** Close the hub, check that no worker, worktree, or branch is left, and delete the hub folder. `main` there stays green, and a feature you dropped halfway leaves no open pull request.
