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
  "title": "Counting the sign RM",
  "owner": "devmarpple",
  "updatedAt": "2026-12-29 18:02",
  "baseSha": "73aeb00",
  "workerCap": 4,
  "planLimit": 15,
  "flowSummary": "One pull request that adds the command",
  "repo": "marpple/vera-sandbox",
  "baseBranch": "main",
  "runId": "run_9cab33b44243",
  "hubWorktree": "/home/dev/orca/workspaces/vera-sandbox/hub-ringgits",
  "hubWorktreeOldName": "hub-ringgits",
  "hubWorktreeOldNameMode": "fixed",
  "lastMsgId": "msg_53bfbcbf189e",
  "runtime": "orca",
  "hubSession": "",
  "hubOldTitle": "",
  "lastMsgAt": "",
  "v": 2,
  "protocolFrom": "1b9fc2e898bdd4f447d1fcbb2c923bbb9ee79cd0",
  "hashForm": 2,
  "autonomy": "low",
  "approvals": "chat",
  "lang": "en",
  "closed": false,
  "ask": "",
  "needs": [],
  "summary": [
    "Upper-case RM counts inside a word too: FORM is 1.",
    "A merge deploys nothing: only the tests run again on main."
  ],
  "refs": [
    {
      "label": "Repo rules",
      "href": "https://github.com/marpple/vera-sandbox/blob/main/AGENTS.md"
    },
    {
      "label": "README (merge rules)",
      "href": "https://github.com/marpple/vera-sandbox/blob/main/README.md"
    }
  ],
  "workers": [
    {
      "lane": "Add the command",
      "item": "N1",
      "worktree": "feat-notes-ringgits",
      "state": "Waits for the merge approval",
      "tone": "support",
      "dispatch": "ctx_e54f4eeef76f",
      "path": "/home/dev/orca/workspaces/vera-sandbox/feat-notes-ringgits",
      "model": "haiku",
      "effort": "low"
    }
  ],
  "lanes": [
    {
      "name": "Add the command",
      "countsAsPr": true,
      "items": [
        {
          "id": "N1",
          "title": "notes ringgits prints the number of RM in the notes",
          "status": "ready",
          "phases": 7,
          "base": "main",
          "branch": "feat/notes-ringgits",
          "ext": "The hub merges it when you approve",
          "head": "748f2b3",
          "done": "The command notes ringgits prints the number of RM in the notes that are not archived, and all 1596 tests pass.",
          "reviewRound": 1,
          "reviewHead": "748f2b321d92c3446d88d14667b5a83e5ac876aa",
          "reviewedDiff": "323197508b046eebda3a3598a4a104922d6ef737",
          "walkthrough": "N1-w1",
          "walkDiff": "323197508b046eebda3a3598a4a104922d6ef737",
          "walkApproved": "N1-w1",
          "pr": 224,
          "prUrl": "https://github.com/marpple/vera-sandbox/pull/224",
          "mergeAsked": "748f2b3"
        }
      ]
    }
  ],
  "decisions": [
    {
      "id": "S1",
      "status": "answered",
      "text": "In which session does the hub run?",
      "answer": "In this session. It is not handed over to a new tab or a new session.",
      "items": []
    },
    {
      "id": "S2",
      "status": "answered",
      "text": "Where are questions and approvals taken?",
      "answer": "Only on the to-do tickets of the dashboard. The chat's question menu is not used.",
      "items": []
    },
    {
      "id": "S3",
      "status": "answered",
      "text": "What is the autonomy level?",
      "answer": "low",
      "items": []
    },
    {
      "id": "S4",
      "status": "answered",
      "text": "On which model do workers and reviewers run?",
      "answer": "The Haiku model, effort low",
      "items": []
    },
    {
      "id": "S5",
      "status": "answered",
      "text": "Do approvals open in Plannotator?",
      "answer": "Plannotator is not used.",
      "items": []
    },
    {
      "id": "PLAN",
      "status": "answered",
      "text": "Start with this plan, one pull request (N1) that adds notes ringgits? It counts every upper-case RM, inside a word such as FORM too, and leaves archived notes out. No worker starts before the answer.",
      "options": [
        "Start with this plan",
        "Change the plan"
      ],
      "recommend": "Start with this plan",
      "items": [],
      "answer": "Start with this plan"
    }
  ],
  "log": [
    "18:02 · CI passed on N1 (#224), so I asked for the merge approval",
    "18:00 · The pull request of N1, #224, is open and CI runs",
    "17:59 · N1's worker pushed the branch and began to open the pull request",
    "17:59 · The walkthrough of N1 was approved on the dashboard (748f2b3), so the pull request opens",
    "17:58 · N1 passed round 1 of the independent review with no finding, and I asked for the walkthrough approval",
    "17:57 · I checked N1's corrected walkthrough and started round 1 of the independent review on Haiku, effort low",
    "17:57 · N1's walkthrough described another order than the code runs in, so it went back before the review",
    "17:55 · N1's worker ended without a walkthrough, so it went back to write one and ask for the review",
    "17:55 · N1 saw its 9 tests fail first, then wrote the code, and all 1596 tests passed",
    "17:52 · Started N1's worker on Haiku, effort low, as you chose",
    "17:52 · The work plan was approved on the dashboard, so N1 starts",
    "17:50 · Wrote the spec and the work plan and asked for the plan's approval"
  ]
};
