# skills

**Parent context:** `../AGENTS.md`
**Generated:** 2026-11-24 · **Updated:** 2026-11-24

## Purpose

The skills the Vera plugin ships. Each folder with a `SKILL.md` is one skill; there are two, `hub/` and `statusline/`. Everything under this folder is installed on a user's machine, so this file is the only guide here: a guide inside `hub/` would be copied by `npx skills`, and one inside `hub/templates/` or `hub/references/` would be counted as a template or a reference by the tests.

## Key Files

| File | Description |
|------|-------------|
| `hub/SKILL.md` | What the hub agent follows: the five rules for every PR, the runtime, autonomy levels, the hub folder, finding or resuming a hub, and the loop. The hub reads it whole at the start and after every compaction, so the steps a new hub follows (the loop reads step 6 of them again for each worker it starts) and the allow list are references |
| `hub/agents/openai.yaml` | How Codex shows the skill, and the policy that keeps it direct-invocation only |
| `hub/VERSION` | The skill's own version, equal to `version` in `.claude-plugin/plugin.json`; a release changes both. `latest.cjs` reads it, because an install made with `npx skills` holds only this folder |

### `statusline/`

| File | Description |
|------|-------------|
| `statusline/SKILL.md` | Direct invocation and setup actions for the terminal status line |
| `statusline/agents/openai.yaml` | Codex invocation policy |
| `statusline/scripts/setup.cjs` | Install, diagnose, update, and restore the current client's settings |
| `statusline/scripts/codex-config.cjs` | Reads and edits Codex's user configuration through app-server |
| `statusline/scripts/codex-hud.cjs` | MCP provider for the Codex terminal footer |
| `statusline/scripts/claude-hud.cjs` | Runs the installed Claude HUD and filters its output |
| `statusline/scripts/claude-filter.cjs` | Restyles Claude HUD output and reconciles usage |
| `statusline/scripts/claude-preset.json` | Claude HUD display settings |
| `statusline/scripts/claude-usage.cjs` | Optional macOS usage cache with the existing Claude OAuth credentials |
| `statusline/scripts/style.cjs` | Shared six-cell health palette |

## Subdirectories

| Directory | Purpose |
|-----------|---------|
| `hub/references/` | One file per situation, read when `SKILL.md` says so (table below) |
| `hub/scripts/` | Scripts the hub runs from the skill's own folder; never copied |
| `hub/templates/` | Files the hub copies into each hub folder |
| `hub/licenses/` | The license of what `hub/templates/` holds from others: highlight.js |
| `hub/agents/` | Codex's interface file |

### `hub/references/`

| File | The hub reads it when |
|------|-----------------------|
| `claude-app.md` | it runs in the Claude desktop app: replaces every Orca command with the app's tools |
| `approvals.md` | before the first approval it asks the developer for, on a resume too, and for each approval while they chose Plannotator: whether approvals open there and, when it is missing, whether to install it (each asked once), how each is shown, and how its decision is read |
| `codex.md` | its session is a Codex session: which of Codex's tools asks the developer, starts the reviewer, and runs a long command, and what the sandbox and the hook's trust change |
| `start.md` | a new hub has passed step 1 of "Start or resume": steps 2-6, from the spec to the first workers; again for step 6 whenever it starts a worker from the loop, and after a compaction during those steps |
| `handover.md` | step 3 of a new hub is done (the session that discussed the feature prepares the hub, and a fresh one runs it); a hub folder has no `state.js`; a running hub moves to another session or workspace; it is not the hub any more |
| `allow-list.md` | it runs `allow.cjs write` for a worker (a worker's start, a level change, and a resume), or a worker reports a refused line |
| `code-review.md` | the level is `very-low`: the developer chooses it, a worker asks "review before commit", a decision about a change arrives, or a worker is cleaned up |
| `splitting.md` | it plans items, or a worker reports a diff over its budget |
| `spec-change.md` | a line of `spec.md` changes, is added, or no longer holds after the plan: whose line it is, where the change is written, which items it touches, and what each item's worker is told |
| `worker-spec.md` | it writes a worker's spec; holds the worker protocol |
| `worker-model.md` | it starts a worker or a reviewer: chooses the model and the effort; and when an item gets a new worker: what of the old worker's record goes |
| `review.md` | an item needs its independent review |
| `reviewer.md` | the reviewer reads it, for the six checks, what blocks, the kind of a finding that does not, and the form of its answer; the hub reads "What blocks" for which findings are severe and for the kinds its final report sorts the follow-ups by |
| `walkthrough.md` | a worker is ready for review, a review passes, or lines change after an approval |
| `voice.md` | before its first message to the developer, on a resume too: what a message is about, which words are the hub's own and what stands in their place, how long a message is, how it says its own mistake, and when a name is said |
| `dashboard.md` | it fills `state.js`: every sentence on the dashboard; and when it copies back a saved `state.js` ("state.good.js") |
| `doctor.md` | the developer invokes the skill with `doctor`: the hub roots it can know, the run of `doctor.cjs`, the four groups its lines sort into, what it reads before it offers a delete, and the rules for every change. No hub run reads it |
| `merging.md` | it asks for a merge approval, and before it merges |
| `no-ci.md` | a pull request that should have green CI shows no check: whether no CI runs there, or it has not started, and what the hub does in each case |
| `cleanup.md` | a PR merged, the developer parks or drops an item, or the hub closes: the last step of the close offers to delete what the hub folder holds besides the record |
| `staging.md` | the work is over 12 PRs, it starts or closes a stage, or a plan grows past 15 unmerged items |
| `update.md` | `latest.cjs` prints an `update:` line at a start or a resume: whether to ask, the update, the reload, and a no |
| `upgrade.md` | it resumes a hub folder built by an older version, or one whose `state.js` has no `hashForm: 2` ("From hashes in the old form") |

### `hub/scripts/`

| File | Description |
|------|-------------|
| `preflight.cjs` | Checks what a new hub needs (git 2.38 or newer, and the `gh` account of the repo in the current folder, whatever `gh`'s other accounts and hosts answer) and prints one `missing:` line per problem, or says that it ran inside Codex's sandbox, where Orca and GitHub do not answer; in Codex without `ORCA_TERMINAL_HANDLE` it gives the export for this terminal; installs nothing With `--gh-user <login>` it asks as that logged-in account in place of `gh`'s active one, without switching it. |
| `latest.cjs` | Compares `VERSION` with `version` in `plugin.json` on `main` and prints one `update:` line, with the commands for this install (the client is told by Codex's install record or by the files of the home folder above the copy, then by a `.codex` folder in the path), when `main` is newer; prints nothing otherwise, offline, or with `VERA_UPDATE_CHECK=0`; installs nothing; `doctor.cjs` requires it for the lookup and the commands, and only a run of the file itself prints |
| `specreview.cjs` | Opens `spec.md` in Plannotator, when it is installed, for the developer to approve or annotate at `start.md` step 3, runs it detached, and reads the decision when the developer answers in the chat; prints `skipped:` without Plannotator; installs nothing |
| `codereview.cjs` | At `very-low`, shows a worker's uncommitted change before each commit, in Plannotator's page when it is installed, records as a git tree what the developer approved, sets an approval aside that they took back (`void`), and checks that every commit of a branch was approved; on Orca a decision in the page wakes the hub; installs nothing |
| `approval.cjs` | Opens the text of one approval (the stages of a project, the work plan, a walkthrough, or a merge) in Plannotator, when the developer chose it for approvals, reads the decision, and on Orca wakes the hub with it; an approval counts only while the text is the one they read, and `void` sets it aside when they take it back in the chat; prints `skipped:` without Plannotator; installs nothing |
| `filereview.cjs` | Required by `specreview.cjs` and `approval.cjs`, never run by the hub: one file shown in Plannotator round after round, and the decision about it |
| `plannotator.cjs` | Required by `filereview.cjs`, `approval.cjs`, and `codereview.cjs`, never run by the hub: finds Plannotator on `PATH` or in `~/.local/bin`, and starts, recognises, and ends the detached process behind one of its pages |
| `statefile.cjs` | Required by `ceiling.cjs`, `trimlog.cjs`, `archive.cjs`, `statecheck.cjs`, `mergecheck.cjs`, `compacted.cjs`, `findhub.cjs`, `doctor.cjs`, and `prune.cjs`, never run by the hub: the one reader of a hub's `state.js`, and the only script here that requires `node:vm`. `run` runs the file as the page does, with one timeout, and gives its `window` as plain data; `topFields` reads plain values of the top object from the text and runs nothing, and leaves a key out when a later entry may give it another value; it also holds the text scanner and the temp-file write those scripts share |
| `findhub.cjs` | Finds the hubs of one hub root, for "Find the hub" and every other step that listed hub folders or project files with a glob, which fails the whole command in zsh when nothing matches: one line per folder with an open hub (`open:`), with only a saved copy left (`saved:`), or prepared and not started (`prepared:`), per file it cannot read as data (`unreadable:`, with the reason), and per project file (`project:` with `Status: open`, `past-project:` otherwise), then `closed:` with the number of closed hubs, and `none:` when there is nothing to resume or start; exit 0 also for a root that does not exist. It reads `closed` from the text with `statefile.cjs`'s `topFields`, runs no file, and writes nothing |
| `doctor.cjs` | Says whether the Vera of a machine is in good shape, and installs, repairs, moves and deletes nothing: `ok:`, or `found:` with the counts, then one line per finding. `problem:` for an install behind the latest version or from another marketplace (the copy it runs from, each scope in `plugins/installed_plugins.json` of a Claude Code folder, each Codex home by its `config.toml` and plugin cache, against the lookup of `latest.cjs`), for a state file or `archive.js` that cannot be read as data, and for a hub root that cannot be listed, is a hub folder itself, or holds an entry that cannot be reached; `warn:` for each state a hub folder of the hub roots it is given was left in (with no sync running: open with every item merged, open and unwritten for `--days`, a counted worker whose worktree is gone; closed with a sync or a worker's worktree still there; only `state.good.js` left; prepared and not started; a folder or file of the root that is no hub), and for this copy behind the latest version where it is a git checkout, or sits in a client's plugin cache while a client's install is current; `note:` for what the next resume sees to, for a folder over `--mb` (with the `prune.cjs` command where its hub is closed), for the sync of a Claude app hub that closed a moment ago, for a folder that holds only a project's stages as Plannotator showed them, and for what could not be looked up or compared. It reads the clients' files and starts neither client: `claude plugin list` writes into a folder it has not set up, and `codex plugin list` can take minutes. It runs a `state.js` as the page does, through `statefile.cjs`. `references/doctor.md` runs it and decides nothing from its lines alone. Exit 1 only with a `problem:` |
| `prune.cjs` | Says what a hub folder holds besides the record of its run, for the last step of "Closing the hub" in `cleanup.md`, for the doctor on a closed hub, and for a developer by hand: one `candidate:` line, largest first, for each entry of the folder that neither the hub folder table of `hub/SKILL.md` names nor a script or a step writes there, and each entry of `handoff/`, with 1 MB or more to free beside the patches and bundles in it, then `total:`, or `ok:` with none, and `cannot check:` for a folder that is no hub folder or that it cannot measure; a line says when the candidate holds a git repo; it writes nothing then, for an open hub too. Names are the record's in any case and Unicode form. With `--delete <name>...` it deletes the candidates named, only where `state.js` says `closed: true` both in its text (`statefile.cjs`'s `topFields`) and when it is run (`run`), and prints `deleted:` for each it deleted a file of, `left:` for a file that is still there, and `refused:`, with nothing deleted, when the hub is not closed or a name is no candidate of the run. It deletes no entry of the record, nothing named `*.patch` or `*.bundle` inside a candidate, and no candidate an entry of the record links into, follows no link, and never removes the hub folder. Its `RECORD` is the table's entries and its `ALSO` the other names the scripts and steps write: add a new one there too |
| `nested.cjs` | Finds what only a submodule or a nested repo of a worktree holds, for step 3 of `cleanup.md` before the worktree is deleted: one `left:` line and exit 1 for each changed or new file in one, a file in the folder of a gitlink that is no repo (a submodule that is not initialised), every commit and stash on no remote branch in a repo whose git folder goes with the worktree (those a gitlink of the index leads to, and those under `modules/`, the ones of a submodule's linked worktrees included), and a repo or a folder git cannot read, a repo without a reflog included. It takes the gitlinks from the index, so one that `.gitmodules` does not name neither stops it nor is skipped, and writes nothing. It does not look for a repo in an ignored folder, or for one that `git init` made in a folder whose files the worktree tracks |
| `allow.cjs` | Writes a worker's permission rules for an autonomy level into its worktree, and takes them back; `explain` says of a line Claude Code refused whether only the whole line matched them, or the `rm` in it |
| `protocolhash.cjs` | Hashes the text a hub's `protocol.md` is written from, so a resumed hub can tell the worker protocol changed |
| `compacted.cjs` | Run by the plugin's compaction hook (`hooks/hooks.json`), not by the hub: for each open hub of the session's repo folder, found in `vera-hubs` in the git common dir that each hub's `sync.cjs` loop keeps, reminds the hub of "After a compaction"; it reads `closed` and `hubWorktree` of each listed `state.js` as data, with `statefile.cjs`'s `topFields`, and runs no file it found through that list; writes nothing, since the session may not be the hub, and prints nothing anywhere else |
| `trimlog.cjs` | Moves the log lines after the 30th out of a hub's `state.js` into `log.md`, and changes nothing else |
| `statecheck.cjs` | Refuses a hub's `state.js` that `node --check` accepts but that holds a value the hub's steps never write: a status, a tone, or a decision's status outside its words, a `closed` that is not true or false, an id that is not one or that two items, two open decisions or two `CUT-<k>` records share, and the like, with one `problem:` line for each, and an item past `todo` that left both `state.js` and `archive.js` since the last copy of the same run, until `--gone` names it (a `todo` one only warns). One `warn:` line, which changes no exit code, for each field that does not fit an item's status (a `ready` item without `reviewedDiff`, an `active` one without a live worker row, and the like), a field of an unmerged item that emptied since the copy (only its branch once the item's workers are all cleaned up), and a `closed` or `hubWorktree` that the compaction hook would read from the text differently from what running the file gives; a warning the copy already had is printed again only with `--resume`. At `high`, a `HIGH-TOLD` record older than the text it stands for gets its line on every run, with the words the developer is owed. After an `ok:` run it saves `state.js` as `state.good.js` through a temp file, and keeps two older copies, `state.good.1.js` and `state.good.2.js`, moved down on `--resume` and ten minutes after the newest copy's generation began, or when that time is ahead of the clock. A `state.js` without `v: 2` is only run, and never saved. It writes nothing else. The hub runs it after every edit of `state.js`, with `--resume` on a resume (`hub/SKILL.md`, "Checking `state.js`") |
| `archive.cjs` | Moves merged items' fields (each keeps a stub), the answered decisions about them, and their done worker rows out of a hub's `state.js` into `archive.js`, which the hub never edits |
| `verdict.cjs` | Reads a saved review verdict, with or without the kind a finding's tag names: records the round in the walkthrough's `review`, prints the blocking findings, prints the `REVIEW:` message for the worker, and prints the round for its PR comment as a reader of the pull request gets it: the findings as two lists under the hub's labels, a label in place of the file of a finding about a file of the hub folder, and no hub, worktree, or home folder of the developer |
| `findings.cjs` | Keeps what became of each non-blocking finding of an item, in `reviews/<id>.findings.json`, for the final report: `left` with its line now when nothing within three lines of it changed since its round, `fixed` when the walkthrough's `fix` says so, and a `look:` line for everything else, which the hub answers with `set`; it reads the saved verdicts by the form of `verdict.cjs` and changes nothing else |
| `report.cjs` | Builds the final report of a closing hub: takes the facts from `state.js`, `archive.js`, the saved reviews and the walkthroughs into `report.json`, keeps the hub's words there, names on `missing:` lines what has no words or stands nowhere, refuses a value of another form in place of dropping it, and writes `report.md` only when nothing is missing; it reads an item without a record of `findings.cjs` from its saved verdicts |
| `rebasedelta.cjs` | After a rebase, prints the parts of an item's head that are not what git makes by itself of the patch the previous review round passed (`changed`, `carried`, `dropped`), for the reviewer to read in place of the whole diff |
| `startfacts.cjs` | Reads what a hub that starts now would start from and prints it as one JSON object, for the start page that comes later; no step calls it yet: the `gh` account and its right, the worker agents installed and signed in, the start branch, its newest commit, the main checkout's branch and counts of what is not committed or pushed, CI, the open pull requests, and Vera's version. Each fact is `ok: true` with its values or `ok: false` with `why`, in words of the script and never a tool's own; none takes another with it, and the whole ends within 15 seconds when every tool hangs. Its head comment is the form. Exit 2 with `cannot check:` for a wrong use or a folder with no remote on GitHub. It takes the lookup of `latest.cjs`, writes nothing and fetches nothing |
| `ceiling.cjs` | Works out the default of `workerCap` and prints it with what set it, as one line (`ceiling:`): half the cores (2 to 4), fewer when the available memory (`vm_stat` on macOS, `MemAvailable` on Linux) or the workers at work in other open hubs of this machine leave less room, never under 1; a number given with `--named` stays, and the line says when the machine carries fewer. Its head comment says which hubs it finds and when a worker counts. It writes nothing; `ceiling` is its form for another script, which `startcheck.cjs` uses |
| `startcheck.cjs` | The check right before a worker starts, as one command: `ok:` only for an item in `todo`, not on hold, with a place under the ceiling free and room on the machine, that waits for no unmerged item, or for exactly one whose pull request is open with no review or walkthrough to come and whose head on GitHub holds the lines a review passed: its changed lines hash to `reviewedDiff`, at the item's `reviewHead` too, which a round may have refused; `held:` with the reason otherwise, and `cannot check:` when `state.js`, git, or `gh` did not answer. With the hub folder alone it prints `places:`, the free places under `workerCap`, who holds the others and which items come next, as `capacity` of `sync.cjs` counts them. Both count what `state.js` does not hold yet: the `ok:` it gave another item in the last 60 s, kept in the hub folder's `starts.json` under a lock, and a worker the sync found in the Run (`discovered` in `live.js`), whose item is `held:`. With `workerCapBy: "machine"` in `state.js` both also hold to what the machine carries at that moment (`ceiling` of `ceiling.cjs`), and say why; a number the developer named, and a hub without that field, are never held by it. The count says when a `worker_done` is not in `state.js` yet. It takes no flag, leaves the PR's CI and the other rules on a start to the hub, asks as the hub's `ghUser`, starts nothing and writes no file but `starts.json` |
| `mergecheck.cjs` | The merge preflight of one item as one command: `ok:` with the head and the changed-lines hash only for a `ready` item whose pushed head, taken from git, is the head GitHub shows, holds the lines the reviewer passed, has no check that failed or still runs (a run that a newer one replaced does not count), does not conflict with its base, and at `very-low` has no commit nobody approved (`codereview.cjs check` with that head); after it one `note:` per fact the merge question names: no check has reported on it (or, with the hub's `--no-ci`, no CI ran on it), the PR is `BEHIND`, a merge state or review that blocks, each item and open PR built on its branch, directly or not; one `refused:` line per reason otherwise, a check named with its conclusion or, while it runs, its status, as `checkswait.cjs` names them; `cannot check:` when `state.js`, git, or `gh` does not answer, or not within its timeout, or GitHub's merge state is `UNKNOWN`. Only a run with `--for-merge` prints a command: as its last line, and only when no note holds the merge back, `merge:` with `gh pr merge` for the method asked for and that head, the repo named with its host where it is not on github.com, with `--admin` only when the hub passed it. With `--queue`, for a base whose merge queue runs a required check, `BLOCKED` holds nothing back and the line has no `--admin`; at `high` the flag changes nothing. The hub runs the script before it asks for a merge and before it merges, and merges with that line alone (`references/merging.md`, "Preflight before asking for approval"). It runs no merge and writes no file in the hub folder: `state.js` and every file but the object store of `codereview.cjs` (`code-review/<id>/objects`), the cache of git objects that the check it runs at `very-low` creates and adds to, stay as they were; in the repo path it runs `git fetch origin`, with the item's branch and its base named in a clone that does not fetch every branch, and in a second fetch when the first one exits 1; git's merge settings do not change its conflict check Its `gh` calls ask as the account `ghUser` in `state.js` names, where it names one. |
| `checkswait.cjs` | Waits for a pull request's checks after `gh pr update-branch`: asks `gh pr view` again until the merge state is computed and every check at the head has a conclusion, and prints `ok:` with the head and the state once two answers in a row agree, `behind:`, `failed:` with every check that did not pass, `waiting:` at its timeout with what had not concluded, or `cannot check:`; an `UNKNOWN` state, an empty rollup, a running check, and with `--after` the head from before the update are never an answer. Its `checks` gives every entry of a check but those of a run that a newer one replaced; `mergecheck.cjs` and `sync.cjs` hold the same function, so change the three together. It runs no merge and no update and writes nothing |
| `stagecheck.cjs` | Checks the stage table of a project file after a move, before a stage starts and before one closes (`--close <n>`): the numbers, the line `Order:`, what each stage needs, and at a close a verdict for each criterion; reads the file and whether each stage's `state.js` says `closed: true`, and writes nothing |
| `stageplan.cjs` | What a hub counts of its plan, the limit it holds that count against, and the project file of a stage hub; required by `startcheck.cjs`, `statecheck.cjs` and `stagecheck.cjs`, never run by the hub |

### `hub/templates/`

| File | Description |
|------|-------------|
| `dashboard.html` | The dashboard page; draws `state.js` with `archive.js` under it, and `live.js` |
| `walkthrough.html` | The walkthrough page for one round of one item; reads the item's place from `state.js` with `archive.js` under it |
| `doc.html` | The page for a Markdown file of the hub folder (a task spec, the feature spec, the worker protocol), in the design of the other two pages; reads the copy the sync keeps in `md/` |
| `state.js` | The sample state; the only template the hub fills and then edits |
| `sync.cjs` | The live sync: worker activity, prompt waits, and CI (of each check, the runs that no newer one replaced) into `live.js`, each under its item's id; on Orca, it takes the dashboard's "Open session" request and shows that worker's worktree; it takes the developer's answers and requests from the two pages, checks each against `state.js`, and keeps them for `--feedback` until `--answered`; on the Claude app, `--wait` wakes the hub when a worker writes a VERA message or stops; the loop keeps the hub folder's line in `vera-hubs`; `--start` starts the loop as a process of its own, which outlives the command that started it in Codex too. It shows no desktop notification: one from a script comes from Script Editor on macOS, not from the app the hub runs in Its `gh` calls ask as the account `ghUser` in `state.js` names, read in every cycle, with that account's token in their environment only. |
| `walkcheck.cjs` | Checks a walkthrough data file against the worker's committed head, and that it explains the code: a guide, a title for each spec line, and its terms; and that each `red` of a failure injection names a test of the round, by the rule the page ties them with; it names the uncommitted files it refuses, and passes an untracked one only by its path (`--left`) |
| `diffhash.cjs` | The changed-lines hash of a PR that the review and the merge compare |
| `highlight.min.js` | highlight.js, which colours the code on the walkthrough page; never edited here, its license is in `hub/licenses/` |

## For AI Agents

### Working In This Directory

- Write to the hub agent as "you", in English, and state each rule once: a section that owns a rule says so, and the others point to it.
- A template is listed in four places (the hub folder table and "Resume" in `hub/SKILL.md`, step 5 in `hub/references/start.md`, and step 1 of the second part of `hub/references/upgrade.md`). Add, rename, or remove one in all four.
- What a developer at `high` is told has a number (`told`), which their hub compares on a resume and after a compaction. When you change what High allows, change "Telling the developer what High allows" in `hub/SKILL.md`, raise the number in "The record of it", and say what is new in `HIGH_NEWS` of `hub/scripts/statecheck.cjs`; `tests/skill-text.test.cjs` fails until the three fit, but cannot see a change of the rules alone, with the text left as it was.
- The worker protocol is the text `hub/scripts/protocolhash.cjs` hashes. A running hub sends a changed protocol to its live workers, so write each rule to hold for a worker that started under the old one.
- Nothing here may hold only on your machine: no absolute paths, user names, or tools beyond the prerequisites in the README.
- Name no model in the instructions: the hub looks up what the agent offers.
- Add no `AGENTS.md` below this folder.

### Testing Requirements

Run `node tools/test-changed.cjs` from the repo root before you push; CI runs the whole suite. The tests that read these files are listed in `tests/AGENTS.md`; most quote sentences, so a reworded sentence needs its test changed in the same pull request.

### Common Patterns

- Scripts are CommonJS (`.cjs`), use only Node's standard library, and run on Node 22, the oldest the preflight allows.
- A script prints a fixed first word the hub acts on (`ok:`, `missing:`, `cannot hash:`, `refused:`, `problem:`, `warn:`, `update:`, and `specreview.cjs`'s and `approval.cjs`'s `open:`, `decided:`, `skipped:`, `failed:`, `decision:`, `feedback:`, `stopped:`, `voided:`, `nothing open:`, and `codereview.cjs`'s `chat:`, `nothing:`, `approved:`, `commit:`, `annotated:`, `pending:`, `closed:`, `changed:`, `held:`, `unapproved:`, `cannot check:`, and `mergecheck.cjs`'s `note:`, `merge:`, and `startcheck.cjs`'s `held:`, `places:`, and `ceiling.cjs`'s `ceiling:`, and `checkswait.cjs`'s `behind:`, `failed:`, `waiting:`, and `allow.cjs`'s `left:`, `only the whole line matched:`, `the rm itself is protected:`, `cannot tell:`, and `nested.cjs`'s `left:` and `cannot check:`, and `findhub.cjs`'s `open:`, `saved:`, `prepared:`, `unreadable:`, `project:`, `past-project:`, `closed:`, `none:`, and `doctor.cjs`'s `found:`, `note:`, and `prune.cjs`'s `candidate:`, `total:`, `deleted:`, `left:`, `cannot check:`); keep those words when you change a message.
- Page labels live in per-language tables inside the two HTML templates (`ko`, `en`); a new label goes into both.

## Dependencies

### Internal

- `.claude-plugin/` names this folder's skills to Claude Code and Codex.
- `README.md` documents the prerequisites `hub/scripts/preflight.cjs` checks.

### External

- Node 22 or newer, `git` 2.38 or newer, `gh`, and either the Orca app with its `orca` CLI or the Claude desktop app. No packages.

## Manual Notes

Notes under this heading are written by people and kept when this file is regenerated.
