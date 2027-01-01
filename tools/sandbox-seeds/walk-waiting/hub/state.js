/* Hub dashboard state. The hub edits ONLY this file; dashboard.html re-reads it every 5 s, and sync.cjs reads it
   to know which workers and PRs to watch (it writes their live activity and CI to live.js, never here).
   After each edit run `node <this skill's folder>/scripts/statecheck.cjs <hub>` (SKILL.md, "Checking state.js"): a syntax
   error makes the page keep its last good screen with a warning, and a pass is saved as state.good.js.
   The renderer ignores fields it does not know, so hub bookkeeping can live here too.
   On a resume and after a compaction, scripts/archive.cjs moves history to archive.js: a merged item keeps only id, title,
   status, phases, pr, repo, and after here, and the answered decisions about merged items and their done worker rows leave
   this file. The page draws both. Never edit archive.js: set a field on the stub here to change it (references/dashboard.md).
   Keep notes in fields, not in comments: archive.cjs writes this file again and keeps only this leading comment. */
window.HUB_STATE = {
  "title": "notes snippets",
  "owner": "devmarpple",
  "updatedAt": "2026-12-31 05:40",
  "baseSha": "b4e8c17",
  "workerCap": 4,
  "planLimit": 15,
  "flowSummary": "",
  "repo": "marpple/vera-sandbox",
  "baseBranch": "main",
  "runId": "run_fad950ac3da4",
  "hubWorktree": "/home/dev/orca/workspaces/vera-sandbox/hub-snippets",
  "hubWorktreeOldName": "hub-snippets",
  "hubWorktreeOldNameMode": "fixed",
  "lastMsgId": "msg_77497655cba6",
  "runtime": "orca",
  "hubSession": "",
  "hubOldTitle": "",
  "lastMsgAt": "",
  "v": 2,
  "protocolFrom": "83ce5919f9541c1056e86feae352d844663ec262",
  "hashForm": 2,
  "autonomy": "low",
  "approvals": "chat",
  "lang": "en",
  "closed": false,
  "ask": "",
  "needs": [],
  "summary": [
    "The whole feature is one small pull request, modelled on the labels command.",
    "A merge into main only runs the test workflow. Nothing is deployed."
  ],
  "refs": [],
  "workers": [
    {
      "lane": "Snippets",
      "item": "N1",
      "worktree": "feat-notes-snippets",
      "state": "Walkthrough waiting",
      "tone": "active",
      "dispatch": "ctx_029ac70a8231",
      "path": "/home/dev/orca/workspaces/vera-sandbox/feat-notes-snippets",
      "model": "haiku",
      "effort": "low"
    }
  ],
  "lanes": [
    {
      "name": "Snippets",
      "countsAsPr": true,
      "items": [
        {
          "id": "N1",
          "title": "Add notes snippets to count notes with the word snippets",
          "status": "walk",
          "phases": 4,
          "base": "main",
          "risk": [],
          "ext": "The review passed. The pull request opens once you approve the walkthrough",
          "branch": "feat/notes-snippets",
          "done": "The command counts the notes with the word snippets, and the full test run passes with 1750 tests.",
          "head": "670b2d6",
          "askId": "msg_77497655cba6",
          "reviewRound": 1,
          "reviewHead": "670b2d689d20a3dd672ccf743ef28faee5e9c959",
          "reviewedDiff": "4da09957e4e13c41573fcea053be6132ca959300",
          "walkthrough": "N1-w1"
        }
      ]
    }
  ],
  "decisions": [
    {
      "id": "PLAN",
      "status": "answered",
      "text": "Start with this plan: one pull request, N1, that adds notes snippets? No worker starts before the answer.",
      "options": [
        "Start with this plan",
        "Change the plan"
      ],
      "recommend": "Start with this plan",
      "items": [],
      "answer": "start"
    },
    {
      "id": "S1",
      "status": "answered",
      "text": "Which autonomy level does this run use?",
      "answer": "Low"
    },
    {
      "id": "S2",
      "status": "answered",
      "text": "Where are approvals given?",
      "answer": "Every approval on the dashboard page or in the chat, and Plannotator is not installed"
    },
    {
      "id": "S3",
      "status": "answered",
      "text": "Which session runs the hub?",
      "answer": "This session, with no handover to a new tab"
    },
    {
      "id": "S4",
      "status": "answered",
      "text": "Which model do the worker and the reviewer use?",
      "answer": "Claude Haiku at low effort for both"
    },
    {
      "id": "K2",
      "status": "answered",
      "text": "What does a merge into main set off, and what must come before it?",
      "answer": "It only runs the test workflow. Before it: a pull request with green CI, squashed"
    }
  ],
  "log": [
    "05:40 · N1 passed round 1 of the independent review with no blocking finding, and its walkthrough waits for your approval",
    "05:37 · N1 corrected its walkthrough, and independent review round 1 started, on Claude Haiku at low effort as you named it",
    "05:36 · N1 finished its code and tests. Its walkthrough left out three promises and had wrong statements, so I sent it back",
    "05:32 · Started the N1 worker on Claude Haiku at low effort, as you named them",
    "05:32 · The developer approved the work plan in the chat",
    "05:31 · Wrote down the spec and planned one pull request, N1"
  ]
};
