# notes snippets

Confirmed by the developer in the chat before the start ("the spec is as I just said").

## Goal
- G1: One new counting command, `notes snippets`, as one pull request with its tests and README line.

## Who
- W1: Anyone who runs the notes CLI and wants to know how many current notes mention snippets.

## Flows
- F1: `notes snippets` prints the count as a bare number; `notes snippets --json` prints `{"count":N}`.

## Decided policies
- P1: It counts notes, not words: a note counts once however often it holds the word.
- P2: The word is matched as `src/commands/labels.js` matches its word: the text is split on whitespace, characters that are not letters or digits are stripped from both ends of each piece, and what is left is `snippets` in any letter case. So `#Snippets,` counts; `snippet`, `mysnippets` and `snippets-x` do not.
- P3: Archived notes are left out. Done and pinned notes count.
- P4: Any argument other than one `--json` is a usage error (exit 2, `Usage: notes snippets [--json]`), checked before the notes file is read.
- P5: The command is read-only: it never saves the notes file, and prints 0 when there are no notes or no notes file.

## Completion criteria
- C1: `notes snippets` prints the number of notes that are not archived and have the word `snippets` in their text.
- C2: `notes snippets --json` prints `{"count":N}` on one line.
- C3: With no notes or no notes file it prints 0, and it changes and creates no file.
- C4: Any other argument exits 2 with one `notes:` line that ends with the usage.
- C5: `notes --help` lists the command, and README.md has one line for it under "Counting commands".

## Test scenarios
- T1 (C1): letter cases, punctuation around the word, near misses, repeats in one note, several notes.
- T2 (C1): archived notes left out; done and pinned notes counted.
- T3 (C2): `--json` with 0, 1 and several notes.
- T4 (C3): no notes and no file give 0; the file keeps its bytes, and a missing file stays missing.
- T5 (C4): an extra word, an unknown option, a second `--json`, and a wrong argument with a broken notes file.
- T6 (C5): the `--help` line and the one README line.

## Not in this feature
- N1: Any change to `labels` or another command, or a shared helper pulled out of them.

## Constraints
- K1: What a merge into `main` sets off: only the `test` workflow; nothing is deployed (`.github/workflows`, confirmed by the developer).
- K2: What the repo requires before a merge: a pull request with green CI, merged by squash (README.md "Check", AGENTS.md, confirmed by the developer).
- K3: Code, comments, commits and pull requests are in English and name no AI agent (AGENTS.md).
- K4: Other hubs and workspaces in this repo belong to other sessions: leave them alone.

## Open questions
- None.

## Standing choices
- S1: Autonomy level: low.
- S2: Every approval is given on the dashboard page or in the chat. Plannotator is not to be installed; do not ask again.
- S3: The hub stays in this session; no handover.
- S4: Worker agent: claude, with Claude Haiku at low effort. Reviewer: Claude Haiku at low effort.
- S5: PR assignee: devmarpple. Reviewer: a fresh code-review subagent. English throughout, pull requests included.
- S6: The developer wants a hub for this one item, small as it is.

## Notes for the plan
- H1: Model: `src/commands/labels.js` and `tests/labels.test.js`. It uses `parseCountArgs` and `printCount` from `src/countflag.js` and `countNotes` from `src/lookup.js`.
- H2: The command table in `bin/notes.js` gets one entry after `slashes`, in alphabetical order. The README line goes under "Counting commands", in the form of the `notes labels` line.
- H3: `main` needs the check `test`, on a branch that is up to date with `main` (repository ruleset).
