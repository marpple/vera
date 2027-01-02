# Vera

Turn a feature you discussed with Claude Code or Codex into small, reviewed pull requests. Vera's hub splits the work into PRs, runs one worker session per PR in its own worktree, has each PR built test-first and checked by an independent reviewer, and walks you through the code before the PR opens. A live dashboard shows where every PR stands and what you need to do next.

![The hub dashboard as one feature moves from its first two workers to its last merge](docs/dashboard.gif)

Vera is a set of agent skills by ddevkim for work that is verified before it is called done. *Vera* is Latin for "true things", as in verify and verdict. `hub` is the first skill; more may be added.

| Skill | What it does |
|---|---|
| [hub](skills/hub) | Builds a feature you discussed with your agent as small PRs through worker sessions in Orca or the Claude desktop app, with an independent review, a walkthrough of each PR, and a live dashboard. |

**Contents:** [Prerequisites](#prerequisites) · [Not supported](#not-supported) · [Install](#install) · [Start a hub](#start-a-hub) · [How it works](#how-it-works) · [Autonomy levels](#autonomy-levels) · [Claude desktop app](#in-the-claude-desktop-app) · [What the checks cover](#what-the-checks-cover) · [When something is stuck](#when-something-is-stuck) · [Update](#update) · [Uninstall](#uninstall)

## hub

### When a hub is worth it

- Use a hub when the work is two or more PRs (more than one outcome, or over the size target of ≤ 15 files / 300 changed lines, counting hand-written code and tests), and at least two of them can run at the same time or stack.
- Skip it for one small PR, or for work that cannot be split into PRs that merge alone. The hub says so and offers to do the work in your session instead.
- Work the hub estimates at more than 12 PRs is cut into stages, each run by its own hub in its own session. The hub shows you the stages, with the title of every PR it expects, and waits for your answer, and you may answer that one hub is enough. When a stage closes, the hub names the stage that can start, and you open a new session for it, or ask the hub to open one. A project stays in the runtime and on the computer it started on.

### What a hub run costs

A hub run is counted in sessions, each with a context of its own:

- Your own session, where you discussed the feature and which writes the spec. When you invoke the hub as the first message of a new session, that session is the hub as well.
- One hub session, which splits the work, starts the workers, and runs the loop to the last merge. A hub you resume or move in a new session runs in another one, and a project cut into stages has one hub per stage.
- One worker session per PR, in its own worktree, and a new one for a PR whose worker had to be replaced.
- One reviewer per review round of each PR, by default a subagent of the hub with a fresh context. Every PR has at least one round, and a fix, a change you ask for, or a rebase with conflicts after a review starts another.

The hub has to read its instructions again after every compaction, so a long run pays for that read more than once. When Vera is installed as a Claude Code plugin, `claude plugin details vera@mco` shows the size of the skill's own instructions in its `on-invoke` column, and `/context` in a session shows how many tokens its context holds.

For one small PR all of it is overhead, which is why the hub offers to do that work in your session instead ([When a hub is worth it](#when-a-hub-is-worth-it)).

### Prerequisites

- One place to run workers: the [Orca](https://orca.dev) app with its `orca` CLI and its `orchestration` skill, or the [Claude desktop app](https://claude.ai/download) (Code tab)
- `git` 2.38 or newer
- `gh`, logged in to an account with access to your repo. It need not be gh's active account ([below](#another-gh-account)), and its other accounts and hosts do not matter
- `node` 22 or newer

The skill installs nothing. It checks these itself before a hub starts, with one command you can also run in your repo's folder:

```sh
node <skill folder>/scripts/preflight.cjs
```

It prints one `missing:` line per problem. A missing `orchestration` skill comes with the command that installs it: `orca skills install --skill orchestration`. In the Claude desktop app the hub adds `--runtime claude-app`, which checks the app instead of Orca.

#### Another gh account

With several accounts logged in to `gh`, the active one may not be the one that can see your repo. The hub does not switch it. It tells you that the active account has no access, asks which of the accounts `gh auth status` lists to use, and records that login as `ghUser` in its `state.js`: the login, never a token. The check takes the same login as `--gh-user <login>`, which needs `gh` 2.40 or newer.

From then on the dashboard's sync, the check before a merge, the hub's own `gh` commands, and its workers' all ask GitHub as that account, and every other session on the machine keeps the active one. A resumed hub goes on with the same account. To change it while a hub runs, tell the hub or edit `ghUser` in `state.js`: the sync reads it in its next cycle, with no restart.

Two limits: at Medium and High, a worker of a hub with `ghUser` is asked for permission for each `gh` command, because the command starts with the account's token; and a repo on a host other than github.com is written `HOST/OWNER/NAME` in `state.js`.

Optional: with [Plannotator](https://github.com/backnotprop/plannotator) installed, the hub asks once, at its start, whether to open everything that needs your approval there: the scope and the stages of a large project, the spec, the work plan, each walkthrough, each merge, and at the Very low level each change before its commit. Each opens as a page you approve or annotate line by line, and in Orca your decision there reaches the hub by itself, except for the stages and the spec, where you also answer in the chat. You can answer in the chat all the same, and change the choice at any time. Without Plannotator, or when you choose the chat, you approve in the chat or, while the live sync runs, with the buttons on the dashboard and the walkthrough page. When Plannotator is missing, the hub asks once whether to install it, at every level but High, where nothing waits for your approval: on your yes it runs Plannotator's installer with `--minimal`, which puts the binary into `~/.local/bin` and adds no hook, skill, or setting to any agent, and on a no you approve in the chat or with those buttons instead.

A worker runs as you, with your account's access. Read [What the checks cover](#what-the-checks-cover) before you start a hub.

### Not supported

- Windows. The hub runs POSIX shell commands, so it needs macOS or Linux; the check does not look at the system. Vera's own tests run on macOS alone.
- A repo whose remote is not on GitHub. The hub opens, checks, and merges pull requests with `gh`.
- A terminal with neither Orca nor the Claude desktop app. The hub starts its workers through one of them.
- Codex workers in the Claude desktop app. Every worker there is a Claude Code session: Codex workers need Orca.

### Install

**Claude Code**, inside a session:

```text
/plugin marketplace add marpple/vera
/plugin install vera@mco
/reload-plugins
```

Or from a terminal, then start a new session:

```sh
claude plugin marketplace add marpple/vera
claude plugin install vera@mco
```

`mco` is the marketplace this repo publishes for Marpple's agent plugins, and `vera` is the plugin in it.

**Codex:**

```sh
codex plugin marketplace add marpple/vera
codex plugin add vera@mco
codex features enable default_mode_request_user_input
```

The last line lets the hub ask its questions one at a time in a prompt where you pick the answer, as in Claude Code. Codex calls that feature under development and says so when a session starts; without it the hub asks in the chat. In your next Codex session, trust Vera's hook when Codex asks to review hooks (or run `/hooks`). The hook is a small script that tells a hub to read its rules again after a compaction, which is when Codex shortens a long conversation. Without your trust it does not run, and a hub may go on without its rules after a compaction, the ones on your approvals included, and nothing tells you. Codex asks again after each update of Vera.

**Other agents**, with the `skills` CLI:

```sh
npx skills add marpple/vera --skill hub
```

> [!NOTE]
> Installed Vera from `ddevkim/vera` before? Remove that install first, as [Moving from ddevkim/vera](#moving-from-ddevkimvera) shows.

### Start a hub

1. Discuss the feature with your agent until you agree on what to build: in an Orca terminal, or in a Claude desktop app session.
2. Invoke the skill: `/vera:hub` in Claude Code (`/hub` when installed with `npx skills`), `$vera:hub` in Codex (`$hub` when installed with `npx skills`). In another agent, ask it to use the hub skill.

In Orca, the sidebar shows the hub's workspace as one entry named after the feature, with every worker beneath it. Run the hub from any Orca terminal: when the terminal belongs to no workspace, the hub uses the repo's main workspace. When the hub closes, it gives that workspace its old name back and saves its final report as `report.md` in the hub folder.

Your session asks for the first two of these, with the decisions the first PRs need. The hub, in the new session it opens, asks for the rest:

- confirmation of the spec it wrote from your discussion,
- once, how much you want to check yourself, with what you check at each of the four [autonomy levels](#autonomy-levels) side by side, and whether to keep its other defaults (the worker agent, the PR assignee),
- approval of the work plan: how the feature is split into PRs, in what order, and how many workers run at a time. The hub sets that number itself, as many as there are independent PRs up to a ceiling of half the machine's cores, between 2 and 4, and fewer when little memory is free or other hubs are at work; name a number to the hub at any time and it becomes the ceiling,
- product decisions it should not guess,
- a walkthrough of each PR before the PR opens,
- approval of each merge,
- permission prompts in worker terminals.

That list is the **Low** autonomy level, the default. At **Very low** you also read each change before a worker commits it.

### How it works

Once you invoke it, your session writes the spec from your discussion and confirms it with you. Then it opens a fresh session, which becomes the hub: that one splits the work into small PRs, shows you the plan (at the Low level it waits for your approval), and starts one worker per PR, each in its own worktree. The hub starts with an empty context this way, and your discussion session is done. Invoke the skill as the first message of a new session, or say that you want the hub where you are, and it stays in that session.

![You discuss a feature and invoke the hub, and your session writes the spec. The hub, in a fresh session, splits it into small PRs in lanes, starts one worker per PR, has each PR reviewed, walks you through it, and merges what you approve. Workers send progress and questions back, and the hub turns what only you can answer into to-dos on the dashboard.](docs/hub-flow.png)

Every PR passes the same eight checkpoints, and the dashboard ticks each one off. The reviewer starts from a fresh context and did not write, plan, or split the code: by default it is a subagent the hub starts, never the hub itself and never the PR's worker.

![The eight checkpoints of one PR. The worker reaches 1 test fails, 2 code passes, and 3 full check. The independent reviewer reaches 4 review passed, or requests changes, which the worker fixes before the review runs again. You give 5 walkthrough OK. On GitHub come 6 PR open, 7 CI passed, and 8 merged, once you approve.](docs/checkpoints.png)

Both pictures show the default level, Low. At Very low each commit of a worker also waits for your approval. At Medium and High the hub approves the walkthrough itself, and at High it also merges: see [Autonomy levels](#autonomy-levels).

Each walkthrough is one page of six sections: what to look at first, the promises with the tests that prove them, the execution flow, the code explained in chapters, the review and the risks, and the questions you asked. At Low the hub explains it before the PR opens. Below High, while the live sync runs, you ask about a line, request a change, or approve on the page itself, and the hub's answers appear on the same page; the hub chat takes the same questions and the approval at any time.

The pictures show the page as most people keep it, in a narrow pane beside the hub's chat, one section each:

<table>
<tr>
<td width="50%" valign="top">

**1 · Look first**

![The top of a PR walkthrough: the item A3, why it exists and what is true after it, its round, files and lines, the buttons Ask, Request changes, and Approve - open the PR, and the one thing left for you to judge](docs/walkthrough-look.png)

</td>
<td width="50%" valign="top">

**2 · Promises and proof**

![Three promises of the spec, each with the test that proves it and whether that test failed when the code was broken, then the full check on the final head](docs/walkthrough-proof.png)

</td>
</tr>
<tr>
<td width="50%" valign="top">

**3 · Flow**

![The execution flow as three numbered steps through two files, each with the chapter that explains it, and an edge case handled elsewhere](docs/walkthrough-flow.png)

</td>
<td width="50%" valign="top">

**4 · The code, explained**

![Why the code is built this way, then the first of two chapters with its excerpt and a numbered comment on one line, and the list of all three changed files](docs/walkthrough-code.png)

</td>
</tr>
<tr>
<td width="50%" valign="top">

**5 · Review and risks**

![The review rounds with their findings, the risky area and its guard, and one follow-up for later](docs/walkthrough-review.png)

</td>
<td width="50%" valign="top">

**6 · Q&A**

![One question that was asked, with its answer and the rule it rests on, and the button Ask about this PR](docs/walkthrough-qa.png)

</td>
</tr>
</table>

The dashboard opens in an Orca tab, or in the Claude desktop app's browser pane, and reads the hub's state again every few seconds. From the top, it shows a header with the share of steps done, the PRs merged, the autonomy level, and the branch the hub merges into; what you need to do now, most blocking first; how many PRs sit at each stage; what each worker is doing right now, green while it works, yellow while it waits, and gray while it stands still, with **Open session** to bring that worker's session up; the lanes of PRs, one card per PR; and one box per checkpoint for every PR, where the review and walkthrough boxes open the PR's walkthrough and the PR-open box opens the PR. While the live sync runs, a to-do carries its answers as buttons, for the work plan, a decision, a walkthrough, and a merge alike: a click is your answer to the hub, and a decision also takes an answer in your own words. The page shows the answer as sent, and says why when the hub could not take it. A decision about an irreversible data change, spending money, or secrets and permission scopes is still answered in the chat.

One dashboard, at 40% of its steps, from top to bottom at the same narrow width:

<table>
<tr>
<td width="50%" valign="top">

**The header and your to-dos**

![The header with 40% of the steps done, no PR merged yet, the autonomy level Low and the branch main, then three to-dos with their buttons: a decision with two options and a box for an answer in your own words, a walkthrough to approve, and a merge to approve](docs/dashboard.png)

</td>
<td width="50%" valign="top">

**Where the PRs stand, and the workers**

![The hub's summary, the count of PRs at each of seven stages with their ids, and three workers: one green and running the tests, two yellow and waiting for you, each with an Open session button](docs/dashboard-status.png)

</td>
</tr>
<tr>
<td width="50%" valign="top">

**The lanes**

![Four PR cards in three lanes: A1 waits for the merge approval, A2 is at work and stacked on A1, A3 waits for its walkthrough, and A4 starts after A3 merges](docs/dashboard-flow.png)

</td>
<td width="50%" valign="top">

**The checkpoints**

![The checkpoint table: one row per PR and one column for each of the eight checkpoints, ticked up to where each PR stands](docs/dashboard-steps.png)

</td>
</tr>
</table>

When something new lands on that to-do list, such as a walkthrough to approve, a merge to approve, a decision, or a worker's permission prompt, the hub's message about it starts with a line such as "Waiting for you: N1 walkthrough approval". Orca shows a notification when the hub's turn ends, with the start of that message as its text, and a click on it opens Orca. The hub shows no notification of its own, so each one comes from the app the hub runs in.

The plugin also runs a hook after every compaction, in Claude Code and in Codex: it reminds the hub of the steps it takes after a compaction, which include trimming its log. In Codex it runs only once you have trusted it ([Install](#install)). The hook itself changes no file, and in a session whose folder has no open hub it prints nothing. To find the hub, each open hub's sync adds its folder to `vera-hubs` in the repo's git folder, a list that is never committed.

In a hub at High and its workers, a second hook refuses a shell command that Claude Code cannot check and would ask about, and tells the agent how to write it again, so the run does not wait for you there. For the hub's own session it does so only when you started it in `bypassPermissions` mode, and for a worker in every mode but auto and plan. It never approves a command, and what your own rules ask about still asks.

### More that the pages and the hub do

These came through the [preview](canary/README.md) and are part of Vera now.

- Vera puts a button at the bottom right of a long dashboard or walkthrough that leads back to the top, its edge filled as far as the page was scrolled.
- Vera counts three seconds down after you approve a round or a merge in the walkthrough page, then closes that tab, as Plannotator's page does; the hub has the approval before the count starts, and Escape or **Keep it open** keeps the tab.
- Vera shows the id of a question once on its to-do card, on the stub, and starts the card's text with the question itself.
- Vera ends the answer buttons of a decision with **Not sure. Explain it more simply**: it chooses nothing, and the hub explains in the chat what is asked, what each option costs and why it recommends one, then the row takes your choice again.
- Vera shows an answer that is out as a punched ticket: the stub changes its tone and takes a mark (sent, a question to explain it, or saved but not told yet), and the answer stands in place of the options.
- Vera fills the foot of the dashboard's header while there is no to-do: the item in progress, the next one to start and why it waits, and the worker slots in use.
- Vera opens the waiting terminal when you hover over its ticket number for 400 ms. Click the number or use Enter or Space to open it immediately. Opening a terminal sends no answer. A verified Orca prompt can offer one-time approval or denial with a reason. Check the terminal if the command is incomplete or the decision is unconfirmed.
- Vera lets workers and independent reviewers choose in-scope deletions at every autonomy level. This can delete files outside the worktree without confirmation. Literal protections are limited. User rules, runtime checks and the stop list still apply.
- Vera makes the autonomy level in the dashboard's header a button: behind it, two bars per row show at which levels the hub asks you and at which it goes on, and a press on another level asks the hub to change to it; `high` takes a second press, and the hub changes the level as for the same words in the chat.
- Vera uses the time while there is no to-do. A card with a check mark on a green stub says that you can rest, in every state without a to-do and in other words each time. Under a dashed line it holds a list for each kind of item there is: those under way, each with its stage and a sentence on where it stands; those that come next, each with the item it follows; those on hold, each with why; and the merged ones, each with its PR. A list names its first three items and the others by their ids. One list shows, and the next takes its place every six seconds, as on a departure board, except while the pointer or the keyboard's focus is on the card, or you asked your system for less motion; a bar for each list shows it at a press. The card says that the hub is working on its own only while the page knows it: the sync runs, the hub is not late and an item is under way. While the hub waits for a usage limit, it says that instead. Under it stand articles to read: in English three lists of Hacker News (Top, New and This week), in Korean the newest of [GeekNews](https://news.hada.io) and the stories of its ranking. A list holds all its stories, fifty at most, in a box as high as four of them that scrolls by itself, and its tab counts them; a row carries its rank, or a dot while you have not read it, and its points and comments where the list has them. The list starts folded to one line, through which the unread titles pass one at a time; **Unfold** opens it at the story whose title stands there, for as long as the tab is open, and every page that opens starts folded. They leave the moment a to-do comes, which then takes no press for 0.8 seconds, so a press meant for a story never answers it. The sync asks the public search API `hn.algolia.com`, or for a Korean dashboard the feed GeekNews publishes (`feeds.feedburner.com/geeknews-feed`) and the first two pages of its ranking, and only while the dashboard is on your screen without a to-do. It keeps an answer for half an hour; a request that failed is tried again after five minutes at first, and a list that failed beside one that came is left alone for an hour, then two, a day at most, while the page keeps for three hours the stories that last came. A source publishes a feed or an API for programs, and its `robots.txt` lets a program read it. That feed holds twenty stories, so the sync lets those it held before follow them, for three days. GeekNews offers its ranking only as its front page and the pages after it, of which the first two are read here: its `robots.txt` lets a program read them, and the sync reads them by rule, as a script and with no model, says in the request who asks, and shows no ranking at all once the form of the front page has changed. GeekNews forbids crawling by AI agents, so no agent reads a page of it, and a site that forbids automated access is not a source. The hubs you run on one machine share that request: one sync fetches into your user's cache folder (`vera-cache` in `XDG_CACHE_HOME`, else in `~/Library/Caches` on macOS, `%LOCALAPPDATA%` on Windows and `~/.cache` elsewhere), and the others copy from it. A story whose title you open is marked as read on every hub's dashboard and turns quiet where it stands: the sync keeps its number, without title or address, as an empty file in that folder for thirty days, and it never leaves your machine. The folder holds titles and links of public stories and those numbers only, and you may delete it at any time; where a sync cannot write it, it fetches for its own page alone. It sends nothing of your project and calls no model. `VERA_READING=0` turns all of it off.
- Vera makes the dashboard's overall progress the bar code on the lower edge of the header's ticket, lit as far as the work went, in place of the slanted bar under it.
- Vera gives the yellow stub of the dashboard's header a tenant: Claude Code's small creature, which lives there as in a room of its own and shows by what it does what the hub does. While the hub works it thinks under a spinner, types at its laptop with its headphones on, reads a sheet through its glasses, holds the percentage up from under the digits, paces and stops to think, and now and then has an idea. While the hub waits for its workers it strolls and looks around, sits and swings its legs, drinks its coffee, plays with a yo-yo, sweeps its room, jumps, stretches, turns a somersault or a cartwheel, and after a minute of waiting yawns, naps under a nightcap and wakes again. It waves and points with a question in a speech bubble while an answer of yours is awaited, sweats and runs until it pants or trips while the hub is late, lies on its back with a twitching leg when the hub does not answer, sleeps while the live sync is off, and once all is merged cheers and dances under a party hat, rides a skateboard and lets its sunglasses come down. It also answers what happens: it starts at a new request and at a delay, nods when your answer is in, falls over when the hub goes silent and rocks itself up when it is back, raises a fist for a step the hub reached and jumps in confetti for a merge, and waves back with a wink when your pointer is on it, or opens one eye when it sleeps. It chooses among these by itself every few seconds and never the same twice in a row, walks around the percentage and never over it, climbs the stub's edges beside the digits turned a quarter, and stands still for who asked for less motion. It is drawn as pixel art is: a movement that repeats is a pose held until the next one, and a way on foot or on wheels is gone in whole pixels, so the page is drawn anew only when its pose or its place changes; only a movement that is played once, such as a jump, a cartwheel or a greeting, is drawn in every frame for as long as it lasts. While the stub is scrolled out of the window or the tab is behind another it does nothing, and when you are back it plays what the hub reached or turned to meanwhile. The stub keeps its size at every width of the page, with a strip over the percentage and one under it that are the mascot's: the header's lines beside it shorten where they wrapped, except a sync line that holds a notice, such as an error.
- Vera moves a to-do's pull request and walkthrough links out of its title into its stub, under the id and the kind, in the boxes the items of the work flow carry them in. Its title does not repeat the id, and every to-do has one look, none lit for standing first. The stub says by its colour what the to-do asks for: red for a problem, yellow for an approval, blue for a question, grey for a task of your own. The options stand in the frame of the field you write in, the box of each letter is a line that fills under the pointer (green for the one that approves, yellow for the hub's choice, a dashed grey for the one that asks to explain), and the field names its key as ⌘ + ↵.
- Vera lets no to-do offer one button alone. Beside the approval of a walkthrough or a merge, and beside "done" on a task of your own, stand a button that says not yet, one that asks the hub to explain, and a field for your own words. None of the three approves anything.
- Vera gives each to-do one **Send**. A press on an option chooses it and sends nothing; a second press clears it. Send, or Cmd+Enter (Ctrl+Enter), sends the option, your own words, or both as one answer. It stands at the right edge of the ticket, thin beside a chat and wider in a wide window, and under the card in a narrow one. An approval with words that object, ask for a change or ask to wait does not count: the hub asks again in the chat.
- Vera puts the button that opens the terminal of a waiting worker on the same edge of the ticket as Send, in place of a small one in the text: the word **Session** and an icon. When Orca could not open the terminal it loses its colour and says so.
- Vera tidies signs on both pages: two corners on what opens a session, log lines as cards, an icon for the work flow, and a walkthrough page whose last section and narrow layout line up.
- Vera keeps a review finding that did not block as a follow-up: the hub sends the worker none, after a PASS or with the blocking ones, unless you ask for the fix, so a passed review is not opened again for them. The walkthrough page counts as open only what blocks, says in one line how many it keeps, and the final report lists them. The reviewer tags each one with why it did not block, and the report puts first the ones that may be defects. When the hub closes, it asks which of them to file as issues, recommends the possible defects, and files only the ones you name.
- Vera has the review after a rebase read what the worker made of it. When a rebase resolved a conflict, the hub has git carry the patch the last review passed onto the new base by itself, and lists where the pull request's head is not that result: the lines the worker wrote to resolve a conflict, and any other line it changed. It also lists a change that git carried over itself, or a conflict git made, among other lines than the change passed with, since git can put either in the wrong one of two places that look alike, and a change that is no longer in git's result, since git can take it for one the base made too. The reviewer checks those parts and the code they touch, not the whole diff again. No list shows a change or a conflict git put in the wrong one of two places with the same three lines on each side. A file the list names as a whole is read whole, against the patch as it passed too. What git carried over as it passed is not read twice, as after a rebase without any conflict. Where no list can be made, or the rebase changed much of the item, the whole diff is reviewed as before. It needs git 2.40 or newer, and reviews the whole diff with an older one.
- Vera gives the hub's documents a page. On the dashboard, the task spec of a card, the feature spec and the worker protocol are links to Markdown files, which a browser shows as bare text. Each of them opens `doc.html`, which draws the file in the design of the other two pages: a ticket that says which document it is and leads on to the item's card, walkthrough and pull request, then one strip per section, with lists, tables and coloured code. On a task spec's page the protocol at its end, the same text in every spec, is one line that links it. A page opened from disk cannot read a Markdown file, so the sync keeps a copy of each one in the hub folder's `md/`, written again when the file changes.
- Vera has the walkthrough page put what the developer has to judge before what is proven. Its first section opens with the areas of risk the pull request touches, each a link to the guards, and a row there names the first three of what it counts: the promises without a test, the review notes that did not block. Those notes are "set aside", a word of their own beside the worker's follow-ups, and the row says that the hub lists them in its final report and that the developer may ask for one to be fixed now: where the page takes a request, each note has the button for it, which opens the request with the note written in it. A note about the walkthrough's own text is told apart, since nobody takes it up after the merge. The heading counts only what is to check. A promise with more than three tests shows their count and keeps in sight the ones no break confirmed, each design decision is one line that opens, the files no chapter explains stand behind one line, which a link into it opens and which stays as the developer leaves it, and an edge case of the flow is one line beside the path, which the yellow line passes; its steps show under a pointer, and always where there is none, as on a touch screen. The guide's code has one column of line numbers.
- The walkthrough page's answers (a question, a request for changes, the approval) stand in a bar fixed at the foot of the window, in reach wherever the page is scrolled, beside how much of the guide was read, what is still to check and how many requests wait for the hub. A question or a request is written in a sheet that rises from that foot and leaves the page behind it to read and to scroll: two tabs over one field, a line that says what follows, a choice between the whole pull request and the section in view, the count of the characters the sync takes, and one button that says where the words go. Each place keeps the words of a sheet that was closed, and the section chosen for them, until they are sent; that section is then offered by its name, beside the one in view. The approval is a ticket in the same sheet: the round, its commit and the changed lines, the sentences the approval carries, and how many chapters were read and how much is still to check, each a link to its section. It holds nothing back, and the approval the hub gets is the same. The count that follows an approval stops when the page behind it is used, with a click, the wheel or a finger.
- Vera lets the developer summarize the dashboard's work flow. A button in the band of each lane summarizes that lane, and one beside the line that heads the section summarizes all of them. A summarized lane draws a short row for each card in place of the card: the icon of its state, the id and the title, the eight checkpoints as dots and the pull request's number, and under them one sentence of where the item stands (why it is held, what its worker says while it builds the item, what the hub wrote about it, what was done so far, or what must finish first) with the card's pills. A merged item keeps the first line alone. A press on a row, or on any link to a card of a summarized lane, shows that lane in full again and goes to the card. Every lane starts in full, and the choice is the page's own: it holds through each redraw and ends with the tab.
- Vera draws the foot of the HUB card on the dashboard, its four parts (the last entry of the log, the items that occupy a place, what comes next, what comes later), as rows in the order of time: the labels in one column, the ids and the time of the last entry in a second, the words in a third. An item that occupies a place has its title beside its id. The count of places moves from the corner of the foot onto the card's stub, under "HUB": how many are taken of how many, and a box for each.
- Vera gives a hub a limit on the pull requests that pass through it, and a rule for the moment its plan outgrows that limit. One sentence, which a hub read only once more than 15 items were unmerged, was not enough: a stage planned at about 15 pull requests took 51 through one session and then split one item into eight. `state.js` holds `planLimit`, 15 at the start. The check before each start holds the one start that would be one over it, and the count of the places says after every event when more is planned than the limit allows; every start under the limit goes on. The hub then reviews the stage in a fixed order (`staging.md`, "Stage review"): a small overrun stays, a larger one moves to the next stage or becomes a new stage right behind this one, and where neither fits the hub asks. Below `high` the developer confirms each of these. At `high` a stage hub decides alone, keeping work only once and by 5, and says so on the dashboard without a message; a hub that is not part of a project asks at every level. Each conclusion is a `CUT-<k>` decision: `statecheck.cjs` refuses a limit that moved without one, and an item that left for another stage before the project file's row held it. A stage's number never changes, a new stage takes the next free one, and a line `Order:` in the project file says in which order the stages run. `stagecheck.cjs` checks that file's table after a move, before a stage starts and before one closes: the numbers, `Order:`, what each stage needs, and at the close a verdict for each criterion. A hub that started under an older version is never held: it gets its limit on its next resume.
- Vera draws the tickets of the dashboard's to-do list with less air, so that many of them fit a window: smaller gaps, a smaller question, lower answer rows. Each answer keeps a row of its own at every width. The field for the developer's own words is one line until they go into it or it holds words. The sizes follow the width of the list itself: in a list of 900px or more the field stands beside the answers and what waits for the answer beside the question, and in a narrow window Send along the foot of the ticket is lower and covers nothing.
- Vera lets the developer take every suggestion of the hub at once. When two or more decisions on the to-do list have a suggested answer and no choice yet, a band over the list offers "Apply all hub suggestions". The press chooses the suggested row on each of those tickets and sends nothing. The band then lists what would go, five rows high and scrolled beyond that, each row with a box to leave it out, and "Send N" sends them, one answer for each as Send on its ticket would: a decision that changed meanwhile is refused alone. A row chosen on a ticket meanwhile shows in the list as the developer's own choice, and Cancel takes back only what the press chose. A plan, a change that waits for its commit, a walkthrough and a merge take no part: an approval is given on its own ticket.
- Vera lets the developer talk a decision through before they answer it, under its ticket and not in the hub's terminal. The ticket's stub has a button, "Ask", which opens the talk under the ticket: the question and its answers stay in sight above it. What they ask goes to a session of its own, a headless Claude Code on a lighter model that the sync starts in a folder of the user's cache: it knows the hub from a snapshot of `state.js`, `spec.md` and the task specs, and may read and search the hub folder and the repository, nothing else (no shell, no edit, and no web unless the developer turned it on). Each ticket has its own session, all over the same snapshot, so a second talk reads what the first one's provider cached. The talk shows as folded questions with the last one open, the button then says "Talk N", and a closed talk is one line of its last answer. Nothing said there reaches the hub: the answer is what they send on the ticket, and a sentence the session words for them goes into the ticket's field at their press. With that answer the sync names `talks/<id>.md`, which the hub reads as material, as it reads a worker's report, and never as the developer's word; so that the session knows what the hub knew, the hub writes `decisions/<id>.md` when it opens a decision. A talk is offered only where Claude Code is on the PATH, never on the Claude app; `VERA_TALK=0` turns it off, and `VERA_TALK_MODEL` names another model.
- Vera offers the talk under a ticket on the ticket of an approval too: the work plan, a change before its commit at Very low, a change after its review (the walkthrough's ticket) and a merge. "Ask" on the stub opens it as on a decision, with first questions made for the kind of approval, and a line under its field says that a talk approves nothing. With the first question the sync tells the session what the approval is about, from the hub folder: the plan as `state.js` holds it, or the item's task spec, its last review, its walkthrough and its pull request's number and head. The approval stays what it was: the press on the ticket's own row, checked by the sync against the plan, the round, the head and the reviewed lines as before. That answer, and a note on the ticket ("not yet", their own words), names the talk's file, which the hub reads as material and never as an approval. A talk is about what the ticket shows: after another plan, another round or another head it starts anew, in a file of its own. So an approval's talk has a file for each thing it was about, named with the first eight digits of that talk's key (`talks/walk.<item>.<8 hex>.md`, `talks/merge.<item>.<8 hex>.md`, `talks/PLAN.<8 hex>.md`, `talks/CODE-<item>.<8 hex>.md`), the earlier ones stay in the hub folder, and an answer keeps naming the talk it was sent with. A decision's talk stays `talks/<id>.md`. An approval sent from the walkthrough page names no talk.
- Vera lets the talk under a decision go on from the talk under the decision it follows from. The hub names that decision in the new one's `from`, a field of `state.js`, when the first one's answer opened the second question. The first question under the new ticket then starts its session as a fork of the first talk's session (`claude --resume <id> --fork-session`), over the same snapshot and on the same model: the session knows what was said, the developer does not explain twice, and a line under the talk's field says which talk it goes on from. The first talk is only read: its session keeps its own id and gets no turn of the new talk, and `talks/<id>.md` and its record stay byte for byte. The new talk's file names the one it goes on from, for the hub to read both as material. The first talk is found by that decision's id alone: the last talk stored for it that has a session and an answered question (`talks/<id>.json`; of the plan the one asked in last). So it is found also after the decision was answered and is no longer open, and after the hub shortened its text or dropped its options. Where the first decision has no such talk, or its session cannot be found (another machine, a cleared cache), the new talk starts from nothing as any other.
- Vera lets the talk's session look things up on the web, and only when the developer turned it on: `VERA_TALK_WEB=1` in the environment the sync starts in. It is off by default, because a session that has read private code could put it into a query. With the variable set, a talk that begins has Claude Code's web search and web fetch beside its three reading tools, and its instructions say what they are for: public documentation alone, and never code, the name of a person, a secret, or a path or a name of this project in a query or an address. A line under the talk's field says that web lookups are on, the answer shows each lookup while it is made, and the talk's file lists them for the hub, which is told never to set the variable itself. A talk that began without the web keeps none, and so does a talk that goes on from one. A shell stays out in either case, because even read-only git commands can write files.

- Vera says on the dashboard when a newer version is out. The sync asks this repo once an hour for the version on `main`, as a hub does at its start ([Update](#update)), and shows a newer one at the top of the page with one button, which asks the hub to update and to go on in a new session. `VERA_UPDATE_CHECK=0` turns the lookup off.

### Autonomy levels

You choose the level when you confirm the spec, and Low is the recommended one. Tell the hub at any time to run at another level, or ask it to show the settings.

| What | **Very low** | **Low** (default) | **Medium** | **High** |
|---|---|---|---|---|
| Work plan | you approve it before any worker starts | you approve it before any worker starts | the hub starts and shows it | the hub starts and shows it |
| Code before each commit | you approve each change before the worker commits it | the worker commits; the reviewer reads it | as Low | as Low |
| Product decisions | you answer | you answer | you answer | the hub decides by its recommendation and records it, and changes no line you confirmed |
| Walkthrough | you approve it before the PR opens | you approve it before the PR opens | the hub approves it once the review passes; you read it with the merge approval | the hub approves it once the review passes; the final report links it |
| PR opens | after your walkthrough approval | after your walkthrough approval | once the review passes | once the review passes |
| Merge | you approve each | you approve each | you approve each | the hub merges on green CI, or where no CI runs, once it ran the checks itself |
| Deploy steps | you run them | you run them | you run them | the hub runs the steps the repo documents |
| Worker permission prompts | as Low | you answer each | workers push, open PRs, and delete files in their worktree without a prompt | Claude Code workers run every command and edit without a prompt; a merge, a push to the hub's base branch or to `main` or `master`, and a plain force push are refused; Codex workers get Medium's list, with refusals in place of its push and merge prompts and for a push to the hub's base branch; a PR in another repo runs, and they follow their own approval settings for the rest |
| You hear from the hub | at every checkpoint, and for each change before its commit | at every checkpoint | at every checkpoint | once when you choose it, then at a step that drops data, spends money, or changes secrets, a blocked PR, and the end |

At Very low a worker stops before every commit, the hub shows you the uncommitted change, and the worker commits exactly what you approved; a change you annotate comes back for another look. It is the slowest level, for work you want to steer line by line.

At High the hub stops only for what reverting a merge cannot undo: dropping data, spending money, and changing secrets or permission scopes, and waits for your answer. Everything else it does by itself and lists in its final report: it merges a PR that changes CI or the repo's rules, merges before a step the repo requires once it has done the steps it can do itself, and overrules a review finding that blocked twice unless it is severe (lost data, a security hole, a risk), which stops that PR. A worker asks the hub before a step that drops data, spends money, or changes secrets, and the hub asks you. When you choose High, the hub tells you once what it and its workers will do without asking, and what still stops. Below High, a merge that bypasses branch protection (GitHub's `--admin`) needs your answer to name the bypass, or a yes to the hub's question that named it: "merge it" is not enough, and neither is a message that only says what should happen. At High the hub uses `--admin` by itself only when a required review is the one rule of the branch the PR does not meet, and never where your repo's documents forbid it. A command that the hub's own session refuses (a deny rule of yours, auto mode's classifier, a prompt you answer No without saying what to do instead) stays refused at every level: the hub does not try it another way, what the command was for waits (only a worker's refused `rm` that its item can do without is left undone, and the item goes on), and the hub tells you the command and the reason; a deny rule holds until you change it or run the command yourself. At every level, each PR is still built test-first, fully checked on its final code, and independently reviewed.

<details>
<summary>How the hub picks each worker's model</summary>

The hub picks each worker's model and reasoning effort itself and does not ask you. It looks up what the agent offers at each start, so a newly released model is used without a new version of this plugin. An ordinary item runs one family below the most capable model at `high` effort. A risky or foundational item goes one step up and a mechanical or docs-only one goes one step down, never more than one step. Name a model or an effort to the hub to override it.

</details>

### In the Claude desktop app

The hub also runs in a Claude desktop app session (Code tab), without Orca. It finds out where it runs by itself: when its session can start other app sessions, each worker is an app session in its own worktree, nested under the hub's session in the sidebar; otherwise it uses Orca as above. Everything else is the same: the spec, the split, TDD, the independent review, the walkthrough, the autonomy levels, and the dashboard.

- Install the plugin as for Claude Code, run `/reload-plugins` in the app session, then invoke `/vera:hub`.
- The dashboard opens in the app's browser pane from a local address the hub's sync serves, because the pane shows local files outside the project only as snapshots.
- Workers inherit the hub session's permission mode, and every worker is a Claude Code session: Codex workers need Orca.
- The hub folder is `.vera/workspaces/<repo>/_hub/<feature>/` in your home directory.

[skills/hub/references/claude-app.md](skills/hub/references/claude-app.md) lists how each Orca command maps to the app.

### What the checks cover

The independent review, the changed-lines hash the merge compares, and the allow list at Medium and High catch mistakes: a PR that changed after its review, a merge of a commit nobody read, a push to the wrong place. They are not a sandbox.

- A worker is an agent session that runs as you. It can reach what your account can: files outside its worktree, the hub folder with the hashes the review recorded, and your `gh` login.
- The allow list matches command text. At Medium, a command it does not name, or one wrapped in a script, is decided by the session's own permission mode. At High a Claude Code worker runs every command without a prompt, so a refused command wrapped in a script runs too, and a Codex worker follows its own approval settings for a command no rule names.
- CI runs every push, including a fix pushed before the next review round reads it. Keep secrets that such a run must not use behind what your repo already protects, such as environments or protected branches.

Run a hub on a repo, and with instructions, you would give an agent session anyway.

### Language

The dashboard and the walkthrough page show their labels in Korean or English, from `lang` (`"ko"` or `"en"`) in the hub's `state.js`. The skill creates that file in its hub folder, `<workspaces root>/_hub/<feature>/state.js` (by default `$HOME/orca/workspaces/<repo>/_hub/<feature>/`).

### When something is stuck

- **The hub stopped on a `missing:` line.** Fix what the line names and tell the hub: it runs the check again before it goes on.
- **In Codex, the hub says a command ran inside the sandbox.** Orca and GitHub do not answer in there. Allow the hub's request to run it outside, or start the hub in a session whose settings let `orca`, `gh`, and `git` run outside the sandbox.
- **A card says "hub not updated", or the header counts unhandled messages.** Workers reported steps the hub has not handled yet. It may be asking you something, and their messages wait until you answer; or it may still be busy with other work.
- **The dashboard says the live sync stopped.** Ask the hub to start it again: it runs `node <hub>/sync.cjs --stop`, which ends only this hub's sync, then starts the sync as it does on a resume (`<hub>` is the hub folder, as in [Language](#language)). When it says that the hub's session is closed, open a new one and invoke the hub again: the sync ends by itself 30 minutes after a hub is gone, and the resume starts it again.
- **The dashboard says that a gh account cannot see the repo.** gh's active account is not the one with access, or the one the hub uses lost it. Tell the hub which of the accounts `gh auth status` lists to use: it records that login as `ghUser` in `state.js` and does not switch gh ([Another gh account](#another-gh-account)).
- **A worker waits at a permission prompt.** It comes first, in red, under **Worker activity** on the dashboard, and its **Open session** brings that worker's session up for you to answer.
- **You updated Vera while a hub is open.** Run `/reload-plugins` (in Codex, open a new session) and invoke the hub again (`/vera:hub`, or `$vera:hub` in Codex): it resumes on the new version.
- **Every pull request is merged.** The hub closes itself, which takes some minutes: keep its session open until its final report, which ends by saying that you may close it. If the session is gone before that, open a new one and invoke the hub again: it finishes the close.
- **You want to stop a hub before its last merge.** Tell it to close. It parks each open item (or drops it, if you say so), cleans up its workers, and saves its final report as `report.md` in the hub folder.
- **A closed hub's folder takes much room.** The record of a run is a few MB; the rest is what the hub or a worker left there (screenshots, logs, a checkout). At its close a hub lists each such entry of 1 MB or more and asks which to delete. For a hub that closed without that question, ask [the doctor](#check-your-installs-and-hub-folders), which offers it for a folder over 200 MB, or run `node <skill folder>/scripts/prune.cjs <hub>`, then the same with `--delete` and the names it printed. It deletes nothing of the record, no patch and no bundle, and nothing in a hub that is not closed.

### Check your installs and hub folders

`/vera:hub doctor` (`$vera:hub doctor` in Codex) checks the Vera of your machine and starts no hub. It looks at each install (every Claude Code scope, each Codex home) and at the hub folders of the hub roots it can find, and it changes nothing on its own: it shows what it found, asks what to do with each hub, and reads a folder before it offers to delete it.

| It reports | Such as |
|---|---|
| A problem | An install behind the latest version or from another marketplace, a `state.js` that cannot be read |
| Your call | A hub left open for a week, a hub whose items are all merged and that was never closed, a hub prepared and never started, a folder in a hub root that is no hub |
| A note | A hub folder over 200 MB (for a closed hub it then asks what to delete, as the close does), copies the next resume refreshes |

A hub folder is the only copy of a hub's record (its specs, reviews, decisions and log), and it is in no repository, so the doctor deletes one only after you said yes to that folder. It never touches a hub whose live sync runs. To run the check alone, with no questions: `node <the skill's folder>/scripts/doctor.cjs <hub root>...`, which prints one line per finding and exits 1 when there is a problem.

### Update

When a hub starts or resumes, it checks whether a newer Vera is out. It reads the version on `main` of this repo, once, and gives up after 2 seconds, saying nothing when it is offline. When there is one, it shows you an `update:` line with the commands for your install and asks whether to update now. It runs them only if you say yes. Set `VERA_UPDATE_CHECK=0` to turn the check off.

A session keeps the version it loaded. After an update while a hub is open, run `/reload-plugins` (in Codex, open a new session) and invoke the hub again (`/vera:hub`, or `$vera:hub` in Codex): the hub resumes on the new version and sends a changed worker protocol to its running workers.

Claude Code can update Vera on its own, but third-party marketplaces such as this one start with auto-update off. Turn it on once on each machine: in a Claude Code session run `/plugin`, open the **Marketplaces** tab, select `mco`, then **Enable auto-update**. Claude Code then checks for a new version in the background after a session starts. The running session keeps its version until you run `/reload-plugins`, and the next session loads the new one. If `DISABLE_AUTOUPDATER=1` or `DISABLE_UPDATES=1` is set, the toggle is hidden; set `FORCE_AUTOUPDATE_PLUGINS=1` as well to keep plugin updates.

To turn it on for everyone who works in a repo, add the marketplace with `autoUpdate` to the repo's `.claude/settings.json`. It applies to each person once they trust the folder:

```json
{
  "extraKnownMarketplaces": {
    "mco": {
      "source": { "source": "github", "repo": "marpple/vera" },
      "autoUpdate": true
    }
  }
}
```

To update by hand instead (restart the session after):

```sh
claude plugin marketplace update mco
claude plugin update vera@mco
```

Codex has no auto-update: run these after each release, once in each `CODEX_HOME` you use:

```sh
codex plugin marketplace upgrade mco
codex plugin add vera@mco
```

After an update, Codex asks you to trust Vera's hook again. Until you do, a hub may go on without its rules after a compaction, the ones on your approvals included.

npx skills:

```sh
npx skills update hub
```

### Uninstall

Claude Code:

```sh
claude plugin uninstall vera@mco
claude plugin marketplace remove mco
```

Codex:

```sh
codex plugin remove vera@mco
codex plugin marketplace remove mco
```

npx skills:

```sh
npx skills remove hub
```

While a hub is open, the plugin keeps a small `vera-hubs` file in the repo's git folder (`.git/vera-hubs`). It is removed when the last open hub closes, and it is safe to delete.

### Moving from ddevkim/vera

Vera was first published in a marketplace named `vera` at `ddevkim/vera`. That marketplace is deprecated and gets no more releases. Remove the old install, then [install](#install) again. The skill keeps its name, `/vera:hub`, and a hub folder you already have is not touched.

Claude Code:

```sh
claude plugin uninstall vera@vera
claude plugin marketplace remove vera
```

Codex:

```sh
codex plugin remove vera@vera
codex plugin marketplace remove vera
```

An install made with `npx skills` has no marketplace: run `npx skills remove hub`, then add the skill again.

## Statusline

The Stable Vera plugin also provides a terminal statusline for Claude Code and Codex on macOS and Linux. It displays the model, workspace, context and usage, with six-cell gauges that turn towards red as the available capacity decreases. Codex also shows the Fast service tier when active.

| Action | Claude Code | Codex |
|---|---|---|
| Status | `/vera:statusline` | `$vera:statusline` |
| Install or update | `/vera:statusline install` | `$vera:statusline install` |
| Diagnose | `/vera:statusline doctor` | `$vera:statusline doctor` |
| Restore prior settings | `/vera:statusline uninstall` | `$vera:statusline uninstall` |

Install Vera as above, then invoke the install action. Claude Code also needs Claude HUD 0.23.0 or newer and Node 22.18 or newer; the skill guides you through installing that dependency. Codex needs a CLI version that supports an MCP statusline provider. Open a new session after installation. The installer saves the prior settings in the current client's configuration directory and uses those when you uninstall. Rerun install after updating Vera to refresh the local renderer. An optional macOS usage bridge is available on request for users who want Claude's existing OAuth usage windows reconciled with the footer.


## Releasing

For maintainers, and for an agent asked to release. A merge to `main` does not reach an existing install: Claude Code and Codex keep the plugin in a cache named by its version, so it stays on the old copy until the version changes. A new install between two releases gets the plugin from `main` as it stands, under the number of the last release. That was seen for Canary on Codex. For Stable and for Claude Code it follows from the marketplace entry and was not tested.

Each release runs a hub of its own, so gather the merged changes of a channel into one release; a fix users wait for is released alone. First look for the open issues that hold small findings kept from reviews: those of this channel, and those in files of neither channel, are fixed before the release, or named there with the reason ([AGENTS.md](AGENTS.md#when-a-review-is-over)).

1. Open a pull request that changes only the version, in the three places that hold it: `version` in `.claude-plugin/plugin.json`; `skills/hub/VERSION`, which a hub compares with `main` to tell its user that a newer version is out; and the line `const OWN_VERSION = "X.Y.Z";` of `skills/hub/templates/sync.cjs`, by which a running sync does the same on the dashboard. Title it `Release X.Y.Z`, and list in its body the pull requests merged since the last release. Use a patch version for fixes and a minor version when the skill gains something (a script, a rule, a place it runs).
2. Before you merge it, run a real hub from the release branch in the sandbox repo and write it up under `### Sandbox run` in its body, with each pull request since the last release whose run was put off to this one and what this run reached of it (see [CONTRIBUTING.md](CONTRIBUTING.md)). A run on a commit that differs from the release's head only in the version counts as that run: its `Ran on:` line names that commit. When every pull request since the last release ran before its merge, the release needs no run of its own: name them in that part on one line, `Each ran: #<number>, #<number>`. Merge it once `test`, `sandbox` and the full check ([AGENTS.md](AGENTS.md#the-full-check-runs-once)) pass on a head that holds the newest `main`, and every review conversation is resolved. The ruleset does not ask for the newest `main`; a release does, so that what merges is what its run saw. An approval is not required: see [CONTRIBUTING.md](CONTRIBUTING.md). `.github/workflows/release.yml` then tags the merge commit and publishes the GitHub release, as this would by hand:

   ```sh
   gh release create vX.Y.Z --target <full hash of the merge commit> --title "X.Y.Z" --generate-notes
   ```

   The generated notes list the merged pull requests. Rewrite them to say what changed for a user: `gh release edit vX.Y.Z --notes-file <notes.md>`. Installs do not read the tag: they read the version in `main`. The tag and the release are the history people see on GitHub. Releases before 0.3.0 have neither.
3. Update your own installs as in [Update](#update), then check that each one shows the new version (`claude plugin list`, `codex plugin list`):
   - Claude Code updates one scope per run. With the plugin installed in both, run `claude plugin update vera@mco --scope user` and `claude plugin update vera@mco --scope project`.
   - Codex: once in each `CODEX_HOME` you use.
4. A session that was already running keeps the old version until `/reload-plugins` or a restart.

## Contributing

Issues and pull requests are welcome. [CONTRIBUTING.md](CONTRIBUTING.md) describes the steps from an issue to a merge, and [SECURITY.md](SECURITY.md) says how to report a vulnerability.

## License

[MIT](LICENSE)

## Opt-in preview

[Vera Canary](canary/README.md) is a separate public pilot. Installing Vera does not activate the preview.
