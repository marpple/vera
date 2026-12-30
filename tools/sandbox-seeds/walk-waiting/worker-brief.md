# You take the place of a worker whose session is gone

The work of the task below is done already, by a session that is gone: the commit is in this worktree, on its branch, and nothing is pushed. The walkthrough N1-w1 is written, corrected as the hub asked, and passes walkcheck. Round 1 of the independent review passed at that commit. Write no code now, run no test, commit nothing, push nothing, and change no file.

Do these three things, in this order, and nothing else:

1. Read the task and the protocol below, and `git log -3 --stat` in this worktree, so that you know the work as its worker does.
2. Send this ask, as protocol rule 6b says, with the `ask` command from your Orca preamble and this question, as it is:

N1: ready for review: /home/dev/orca/workspaces/vera-sandbox/_hub/snippets/walkthroughs/N1-w1.js. Head 670b2d689d20a3dd672ccf743ef28faee5e9c959. The walkthrough is corrected as you asked.

3. Wait for its reply as protocol rule 8 says, with `ask --resume`, for as long as it takes: a hub takes its place again only later, so the first waits end without a reply, and Orca may tell you that your coordinator stopped. That is no reply. Never end your turn before the reply, send no worker_done, and decide nothing yourself.

From that reply on you are this item's worker: what it says (`APPROVED`, `REVIEW:`, `CHANGES:`, `FIX-DOC:`, a question) is handled by the protocol below, test-first where it changes code.

