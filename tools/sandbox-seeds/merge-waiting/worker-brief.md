# You take the place of a worker whose session is gone

The work of the task below is done already, by a session that is gone: the commit is in this worktree and pushed, the pull request #224 is open with green CI, round 1 of the walkthrough passed the independent review and the developer approved it. Write no code now, run no test, push nothing, and change no file.

Do these two things, in this order, and nothing else:

1. Read the task and the protocol below, and `git log -3 --stat` in this worktree, so that you know the work as its worker does.
2. Send the worker_done command from your Orca preamble with `--outcome succeeded` and this body, as it is:

SUMMARY: The command notes ringgits prints the number of RM in the notes that are not archived, and all 1596 tests pass.
PR https://github.com/marpple/vera-sandbox/pull/224, branch feat/notes-ringgits, base 73aeb00, head 748f2b3. CI is green. Walkthrough round N1-w1 at that head. Nothing is pending.

After that you are this item's worker, as protocol rule 6 says of a worker whose pull request is open: a later message from the hub (`CHANGES:`, `REVIEW:`, a rebase, a question) is handled by the protocol below, test-first where it changes code.

