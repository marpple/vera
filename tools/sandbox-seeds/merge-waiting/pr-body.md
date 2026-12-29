## What and why

Adds `notes ringgits`, which prints how many times the ringgit sign `RM` occurs in the title and body of every note that is not archived. `--json` prints the same count as `{"count":N}`. The command only reads the notes file.

## Behaviour

- Archived notes add nothing. Done and pinned notes are counted.
- Only upper-case `RM` counts. Each non-overlapping `RM` counts once, also inside words or beside digits (`RM5` is 1, `RMRM` is 2, `FORM` is 1).
- `rm`, `Rm`, `rM`, `R M`, `R` followed by a line break and `M`, `MYR`, and a lone `R` or `M` do not count.
- Any argument other than one `--json` exits 2 with `Usage: notes ringgits [--json]`. The argument check runs before the notes file is read.
- A missing notes file prints 0 and creates nothing. An existing file keeps its bytes.

## Flow

1. `bin/notes.js:179-182`: the command is looked up by name and its `run` is called.
2. `src/commands/ringgits.js:17-20`: the arguments are checked with `parseCountArgs` from `src/countflag.js`, then the notes file is loaded.
3. `src/store.js:11-18`: the notes file is read, never written; a missing file gives an empty list.
4. `src/commands/ringgits.js:22-23`: the `RM` counts of the notes that are not archived are added up and printed with `printCount`.

## Files

| File | Added | Removed |
| --- | --- | --- |
| `bin/notes.js` | 1 | 0 |
| `src/commands/ringgits.js` | 27 | 0 |
| `tests/ringgits.test.js` | 145 | 0 |

Base: `origin/main` at `73aeb00`. Head: `748f2b3`.

## Red evidence

Written before `src/commands/ringgits.js` and the registration existed. `node --test tests/ringgits.test.js` gave 0 pass and 9 fail. Each test failed on an assertion with status 2 and `notes: unknown command "ringgits"`, for example `tests/ringgits.test.js:36`, `:45`, `:62`, `:71`, `:79`, `:91`, `:121`, `:140`, and the help assertion at `:103`.

## Failure injections

Each was applied to `src/commands/ringgits.js`, run, and restored. The file was restored afterwards and the test file went back to 9 of 9 passing.

- Archived filter removed (`note.archived !== true` replaced by `true`): 4 tests red: the `--json` test, the done-and-pinned total, the existing-file bytes test, and the archived-only test.
- Case ignored (text uppercased before splitting): the "does not count lower or mixed case" test red.
- One count per note holding a sign instead of per occurrence: 3 tests red: the `--json` test, the done-and-pinned total, and the per-note count test.

## Verification

`node --test` on the head: 1596 tests, 1596 pass, 0 fail, exit 0.

## Unverified

CI on GitHub was not yet run when this body was written. It is checked after the push.

## Risk

None: no data is written, and no shared file (`src/countflag.js`, `src/store.js`, `tests/helpers.js`) is changed.

## Not in this PR

Full-width `ＲＭ`, the currency code `MYR`, and lower case `rm` are not counted. No amounts are read or added up. `README.md` is not changed.

