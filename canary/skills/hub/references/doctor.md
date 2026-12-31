# The doctor: checking the Vera of this machine

Read this when the developer invokes this skill with `doctor` as the whole of what follows its name (`/vera-canary:hub doctor`, `$vera-canary:hub doctor` in Codex), or asks whether their Vera installs and hub folders are in good shape. It starts and resumes no hub: run no preflight, no `findhub.cjs`, build no `state.js`, and follow nothing else in [SKILL.md](../SKILL.md) but "Language". When you are a running hub, finish your cycle first, and never apply step 4 to your own hub folder.

`scripts/doctor.cjs` reads and reports. It installs, repairs, moves and deletes nothing, so every change below is yours to make, and each one needs the developer's yes.

Quoted strings in this file are examples, in English: write the same meaning in the developer's language.

## 1. Find the hub roots

A hub root is the folder that holds hub folders, `<root>/_hub-canary/` in [SKILL.md](../SKILL.md), "Hub folder". Collect the ones you can know:

- On Orca: `<directory>/_hub-canary/` for each directory that holds a worktree in `orca worktree list --json`, where that folder exists.
- On the Claude app: each `<home>/.vera/workspaces/<repo>/_hub-canary/` ([claude-app.md](claude-app.md), "Hub folder").
- Any root the developer names.

Say which roots you found before you go on. The script looks nowhere else: a hub in a root you did not pass is not checked, and you say so when the developer asks about one.

## 2. Run the check

`node <this skill's folder>/scripts/doctor.cjs <root>...`, each root as an absolute path. Add `--codex-home <dir>` or `--claude-home <dir>` for each configuration folder the developer names beyond the one this session runs with, and `--days <n>` or `--mb <n>` when they ask for another limit than 7 days and 200 MB.

The first line is `ok:` or `found:` with the counts. Exit 1 means at least one `problem:` line, not that the run failed; exit 2 is a wrong invocation. On `ok:` with no `note:` worth a word, tell the developer and stop. A `note:` that names `prune.cjs` is always worth one: go on to step 3, whatever the first line says.

## 3. Sort the lines

Show the developer a summary by group, not the raw lines, and name each hub by its repo and its slug.

| Group | Lines | What you do |
|---|---|---|
| One right answer | An install behind the latest version, a plugin from another marketplace, this copy behind an install that is current (a reload, not an update), a checkout behind the latest version (a pull, when the developer wants it) | Show the line's command and run it after one yes for the group. After an update, [update.md](update.md), "After the update", holds: the session keeps its old copy until it reloads |
| The developer's call | An open hub that was left, an open hub whose items are all merged, a hub prepared and not started, a closed hub whose sync runs or whose workers' worktrees are still there, a closed hub's folder over the size limit, a hub with only `state.good.js` left, a folder or a file that is no hub | Ask per hub (step 4) |
| Something is broken | A `state.js` or an `archive.js` that cannot be read as data, a root or an entry that cannot be reached | Read the file or the folder yourself, say what you see, and ask before you change it. A `state.js` that does not run is repaired as [dashboard.md](dashboard.md), "state.good.js", says, by the hub's own resume |
| Nothing to do now | An open hub that waits at its close for the developer's decisions, copies of the templates that are not this copy's, an older layout, a folder over the size limit whose line names no command, the sync of a hub that closed a moment ago, a folder with a project's stages as Plannotator showed them, a record of a project whose folder is gone, what could not be looked up | One sentence for the group. Ask nothing |

## 4. Ask about each hub that is the developer's call

A line says what the script saw, not what the folder is worth. Before you offer a choice that deletes, read the target yourself and say what it holds:

- For a hub folder: its title, how many items are merged and which are not, whether a worker row names a worktree that still exists, and when it was last written.
- For a folder or a file that is no hub: its entries. A hub of an older layout kept its specs, reviews and patches beside the hub folders. When an entry's name carries the id of an item of a hub in that root, it belongs to that hub: say so, and treat it as part of that hub.
- For a closed hub's large folder: what the line's command prints. It lists, and deletes nothing. On its `ok:`, no single entry of 1 MB or more lies beside the record: say so in one sentence, with the largest part the line names, and ask nothing.

Then ask, one hub at a time or several of one kind together when the developer asked for speed. "Leave it as it is" is always among the choices.

| What the line says | Choices beside leaving it |
|---|---|
| Open, every item merged | Resume it to finish the close ([cleanup.md](cleanup.md), "Closing the hub"): a new session, invoked with its slug, once the developer said that no session still runs this hub |
| Open, left for days | Resume it, or resume it to park what is left and close it, once the developer said that no session still runs this hub. Deleting it is a choice only after you named each item that is not merged, and each patch or bundle under `handoff/`. When its `spec.md` begins with `Project:`, it is a stage: say that its project then reads the stage as not started ([staging.md](staging.md), "The project file") |
| Prepared and not started | What the folder holds decides, by the table of [handover.md](handover.md), "A handover that was cut short". Deleting the folder is a choice only for `spec.md` with `ready.md`. With `taken.md`, or `spec.md` alone, a session may still be at it: ask the developer whether that session is open before anything else, and go on as that table says |
| Closed, its sync still runs | Stop the sync with the line's command |
| Closed, a worker's worktree is still there | First find whose it is now: a later hub or the developer may have taken the folder (`git -C <path> branch --show-current`, the worker rows of the open hubs in that root). Only one that is still this hub's is cleaned up, as step 1 of [cleanup.md](cleanup.md), "Closing the hub", does |
| Closed, its folder over the size limit | Delete what the developer names of what the line's command lists, by the rules of step 6 of [cleanup.md](cleanup.md), "Closing the hub", and with `prune.cjs --delete` alone. The folder and its record stay |
| Only `state.good.js` left | Resume it, which puts the copy back |
| A folder or a file that is no hub | Delete it, once you said what it holds and it belongs to no hub that is kept |

Rules that hold for every choice:

- Never touch an open hub whose sync runs: the script prints no line that asks for it, and a session is using the folder. A closed hub's sync that still runs is the one exception, and its line holds the command that stops it.
- No running sync does not show that a hub's session is gone. A second session that resumes a hub takes its Run from the first ([handover.md](handover.md), "One hub session at a time"), so ask before every resume whether a session of that hub is still open.
- Never delete on the script's line alone, and never several folders with one command: one path you looked at per `rm -r`, never `rm -rf`, and never a path you built from a pattern. Inside a closed hub's folder that stays, nothing is deleted with `rm`, only with `prune.cjs --delete` and the names the developer gave.
- A yes to one hub is not a yes to the next. A yes to "delete what is finished" does not cover a hub with an item that is not merged.
- A hub folder is the only copy of its record: the specs, the reviews, the decisions and the log are in no repository. Say that once before the first delete. The worktrees and branches of its workers are not part of the folder: leave them unless the developer asks, and then follow [cleanup.md](cleanup.md).
- You resume no hub in this session. A resume is a new session the developer starts, or one you launch as [handover.md](handover.md), "Launching the session", says, when they ask you to.

## 5. Run it again

Run the same command again and tell the developer what is left, and why each remaining line stays: their choice, a hub in use, or something this session cannot do.
