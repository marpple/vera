# When archive.js is gone, or lacks an item

Read this when a script names it: `refused: archive.js` from `archive.cjs`, `warn: archive.js` from `statecheck.cjs`, or `lost:` from `report.cjs`. `archive.js` was the only file that held the fields of the items the line names, the answered decisions about them, and their done worker rows. Until you did this, `archive.cjs` moves nothing. Everything else goes on: hold no worker, review or merge for it.

Quoted strings in this file are examples, in English: write the same meaning in the developer's language ([SKILL.md](../SKILL.md), "Language").

Tell the developer in your next message, at every level: which items, and that what you decided alone about them may be gone. Ask once whether the file was moved or deleted, and whether they have it in the trash or a backup. Do not search their machine for it. When the hub is about to close, do not wait for the answer: go on with step 2.

1. **The file is found**, in the hub folder under another name, in the trash, or in a backup.
   - No `archive.js` in the hub folder: copy the found one there and run `archive.cjs`. On `ok:` nothing is lost, and you are done. For the items it still names, go on with step 2.
   - An `archive.js` is there: leave it. Set each field the found one has for a named item on its stub in `state.js`, and put the decisions about it that `archive.js` lacks back into `decisions`. An item that has all of them again needs no `lost`.
   - An `archive.js` that does not run is not lost: rename it to `archive.broken.js`, and take from its text what you can, as from a found one.
2. **The file does not come back.** Write the loss down in `state.js`, and never create `archive.js` yourself: one without these items would pass for the whole. In one edit, set on the stub of each item the line names:
   - `lost`: one sentence that says what of its history is gone ("What I decided alone about it is gone"). Set it also when you found nearly all of it: the final report names the item by it.
   - What a record still gives, and never a guess. All of its fields, when `state.good.js`, `state.good.1.js` or `state.good.2.js` still holds the item whole. Otherwise `prUrl`, `mergeSha`, `branch` and `base` from `gh pr view <pr> --repo <repo> --json url,mergeCommit,headRefName,baseRefName`; `walkthrough` and `done` from the newest `<id>-w<n>.js` in `walkthroughs/` and its title; `reviewRound` from the highest `<id>-r<n>.md` in `reviews/`; `overruled` from `<hub>/log.md` and `log`.
   - Into `decisions`, each decision about it that `<hub>/log.md` or `log` tells: `answered`, with its `items`, and with `by: "hub"` when you took it alone. Write no approval again, and no worker row.
3. Run `statecheck.cjs`, then `archive.cjs`: it moves what you wrote, `lost` with it, into a new `archive.js`, and works as before.

An item that never had more than its stub lost nothing: set its `done`, and no `lost`. When the file turns up after step 3, set its fields on the stub as in step 1, with `lost: ""`.

At the close, the worker rows of these items are in neither file: look for their workers and worktrees, by item id and branch, in the lists that step 1 of [cleanup.md](cleanup.md), "Closing the hub", reads.
