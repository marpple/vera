# Counting the sign RM (`notes ringgits`)

## Goal
- G1: The notes CLI gets a read-only command `notes ringgits`. It counts how often the ringgit sign `RM` occurs in the notes.

## Who
- W1: Someone who uses the notes CLI and wants to know how often a ringgit amount is written in the notes.

## Flow
- F1: `node bin/notes.js ringgits` prints the count as one line with a number.
- F2: `node bin/notes.js ringgits --json` prints the same count as one line `{"count":N}`.

## Rules that are settled
The developer said to model it on `src/commands/cedis.js`, so these rules are that command's.
- P1: Archived notes are left out. Done and pinned notes are counted.
- P2: Only upper-case `RM` counts. Each `RM` that does not overlap another counts once, also beside a digit or inside a word (`RM5` is 1, `RMRM` is 2, `FORM` is 1). `rm`, `Rm`, `rM`, `R M` with a space or a line break between the letters, and `MYR` do not count. This is how `src/commands/kwachas.js` counts `ZK`, a sign written in letters.
- P3: It is read-only. It never saves the notes file, prints 0 when there are no notes or no notes file, and creates no file.
- P4: It takes one `--json` and nothing else. Any other argument is a usage error (exit code 2), and the arguments are checked first, also when the notes file is broken.
- P5: `--json` prints `{"count":N}` and nothing more.

## Completion criteria
- C1: `notes ringgits` prints the total number of `RM` in the titles and bodies of all notes that are not archived.
- C2: `notes ringgits --json` prints the same count as `{"count":N}`.
- C3: Any other argument gives exit code 2 and an error that ends with `Usage: notes ringgits [--json]`.
- C4: Without a notes file it prints 0 and creates no file, and an existing notes file does not change by one byte.
- C5: `notes --help` lists `ringgits` with a one-line summary.

## Test scenarios
- T1 (C1): a note without `RM`, with one, with several, and with them split between title and body, each counted.
- T2 (C1): `rm`, `Rm`, `rM`, `R M`, `R\nM`, `MYR`, a lone `R` and a lone `M` give 0.
- T3 (C1): done and pinned notes are added and archived notes are left out.
- T4 (C2): the count of `--json` equals the count printed without it.
- T5 (C3): an unknown option, a spare argument and `--json` twice exit with code 2, also when the notes file is broken.
- T6 (C4): a missing notes file stays missing, and an existing one keeps its bytes.
- T7 (C5): the output of `--help` holds the `ringgits` line.

## Not this time
- N1: The currency code `MYR`, lower case `rm` and the full-width `ＲＭ` are not counted.
- N2: No amount is read or added up.
- N3: README is not changed. Neither `cedis`, the model, nor the newest command has a line there.

## Constraints
- K1: What a merge sets off: a push to `main`, where only the test workflow (`.github/workflows/test.yml`) runs again. Nothing is deployed. README says "Nothing here is used in production".
- K2: What the repo requires before a merge: by `README.md`, only through a pull request, with green CI, by squash. The rule of `main` requires the check `test` and the newest `main`. There is no other step for a person.
- K3: `AGENTS.md`: no dependencies and no build step. Each command has one file in `src/commands/` and one test file in `tests/`. Only `src/store.js` reads and writes the notes file. Code, comments, commits and pull requests are in English and name no AI agent.

## Open questions
- None

## Standing choices (the developer made them before the hub started)
- S1: The hub runs in this session. It is not handed over to a new tab or a new session.
- S2: The chat's question menu is not used. The settings, the plan's approval, walkthrough approvals, merge approvals and every other question and approval go through the to-do tickets of the dashboard alone. The defaults are not asked.
- S3: The autonomy level is low.
- S4: Workers and reviewers run on the Haiku model with effort low. The worker agent is claude.
- S5: Plannotator is not used. No approval opens as a Plannotator page.
- S6: It is one small pull request, and it still runs as a hub.
- S7: The PR assignee is devmarpple, and PR bodies, commits and PR comments are in English (the default).

## Notes for the plan
- H1: Three files change: `src/commands/ringgits.js` (new), `bin/notes.js` (one line that registers the command, in alphabetical order, after `riels`), `tests/ringgits.test.js` (new).
- H2: `src/commands/cedis.js` counts with `text.split(sign).length - 1`, and checks the arguments and prints with `src/countflag.js`. `tests/kwachas.test.js` is the example of tests for a sign written in letters.
- H3: The summary is `Print the total number of ringgit signs RM in the texts of notes that are not archived`.
- H4: The check is one command, `node --test`. CI runs the same tests in four parts, and the required check is named `test`.
- H5: `main` takes a merge only from a pull request that holds the newest `main`. When other work merges first, the branch is updated and the checks are awaited again.
