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
- **When you go on** after a compaction, in a session that was opened again, under another account or in the other client, this skill's folder is the one `state.js` names as `skill`, also when the text or the skill of your session names another. When the `VERSION` there is not that of the text you hold, read its `SKILL.md` whole first. What the client it came from needs, such as its update command, stands in `origin.json` beside that folder, and the scripts read it there.
- **`wrong folder:`** from a script: you ran it from another folder than that one, and it did nothing. Run the line it gives, and stay in that folder. This reaches you also where no hook reminds you, as in Codex before the developer trusted it.
- **When the copy is missing or damaged**, the scripts say so. Run from the newest version folder of your client, leave `skill` as it is, tell the developer once in one sentence, and ask nothing.
- **A hub whose `state.js` has no `skill`** was started before this, or without a copy: make none for it. It runs from the folder its text came from, as before.
- **At the close**, the last paragraph of [cleanup.md](cleanup.md) gives the copy back.

## When an update was installed

[update.md](update.md) sends you here once you verified the new version, for a hub whose `state.js` has a `skill`. Do it before a new session, or this one after `/reload-plugins`, goes on with the hub: that session would be led back to the old copy, and the update would never end. The new version's folder is the one in your client's plugin folder that is named `hub` and whose `VERSION` is the new one.

1. Run `node <the new version's folder>/scripts/owncopy.cjs "<the new version's folder>"`.
2. In one edit of `state.js`, write the old value of `skill` into the log line of the update, unless one is logged there already, and change `skill`. On `copy:` it is the folder after that word: then run `node <that folder>/scripts/owncopy.cjs --named <hub>`. On `client:` take it out: the hub goes on without a copy of its own, and you say so in one sentence.

The old copy stays until the hub is closed, but its scripts print `wrong folder:` from now on. When no new session takes the hub and you go on with it, you run the new version: read its `SKILL.md` whole, and copy the templates as "Resume" there does.

Never delete a copy yourself, and never change one: another hub may run from it.
