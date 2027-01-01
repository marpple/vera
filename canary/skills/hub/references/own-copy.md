# Running from a copy of your own

The folder this text came from belongs to your client. An update can take it away while you work: Codex does so after each release, as soon as anybody opens a session. So a new hub on Orca makes a copy of this skill that no client knows, and runs from that. On the Claude app, leave this out.

## At the start

Do this for a new hub when step 1 of [SKILL.md](../SKILL.md), "Start or resume", lets you go on, so after any update it told you to install, and before you ask, write or take anything. A session that only prepares a hub does it too. Run it in the repo's folder:

`node <this skill's folder>/scripts/owncopy.cjs "<the folder this text came from>"`

In the quotes stands the folder this text came from as your client named it, also when it is gone by now. In Codex, run this and every other command of this file outside the sandbox ([codex.md](codex.md), "The sandbox"). Go by the first word of each line:

| It prints | You |
|---|---|
| `copy:` | From now on "this skill's folder" and "<skill folder>" mean the folder after this word, in every file of this skill. Read the references there, and run the scripts there. Never write into it |
| `read:` | The copy has another version than the text you hold. Read the file it names whole, before anything else, and go by it from then on: where the two differ, the new one holds |
| `client:` | There is no copy. Go on from the folder after this word, and tell the developer in one sentence that this hub runs without a copy of its own, and why. Nothing else changes |

Say nothing to the developer about a copy that was made.

## Later

- **Once `state.js` is there**, [start.md](start.md), step 5, writes the copy into it as `skill` and has the script note that this hub holds it. Until then your session holds it, for three days.
- **After a compaction before that**, run the line above again. It names the same copy.
- **When this skill's folder is gone** while you work, run from the newest version folder of your client, and go on.
- **A hub that resumes** runs from the folder its text came from, as before. Leave `skill` as it is. A hub whose `state.js` has no `skill` was started before this, or without a copy: make none for it.
- **At the close**, the last paragraph of [cleanup.md](cleanup.md) gives the copy back.

Never delete a copy yourself, and never change one: another hub may run from it.
