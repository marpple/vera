# Security policy

## Supported versions

Security fixes go into the latest release on `main` only. If you run an older version, update first.

## Reporting a vulnerability

**Do not open a public issue for a vulnerability.** Use GitHub's private vulnerability reporting.

1. Open the [private report form](https://github.com/marpple/vera/security/advisories/new).
2. Say which file or script is affected, how to reproduce it, and what it lets someone do.
3. A maintainer answers in that private thread, and the report stays private until a fix is released.

## What counts as a vulnerability

Vera's allow list, independent review, and changed-lines hash catch mistakes. They are not a sandbox: a worker session runs with your account's access. ["What the checks cover"](README.md#what-the-checks-cover) in the README states this limit.

| | Examples |
|---|---|
| Report it privately | A script or page reads or writes files outside what the docs say; the dashboard or the walkthrough page runs code it should not; the allow list lets a command through that the docs say it asks about |
| Open a normal issue | Behaviour that matches a documented limit; a bug with no security effect |

## Reviewing a public contribution

Before opening a pull request, check the commits as well as the final diff. Use synthetic examples. Review screenshots, logs, fixtures and sandbox evidence for personal paths, customer data, private URLs, credentials and live hub state. Keep private reports out of public issues, pull requests and CI logs.

If a credential was published, notify its owner privately and revoke or rotate it promptly. Removing a file leaves earlier copies in history and forks. Coordinate any cleanup with a maintainer. Never paste the value into a report.

### Checking outgoing commits

Fetch the trusted base and run `node tools/check-publication.cjs` after committing and before pushing. It checks every commit in `origin/main..HEAD`. If your fork uses a different base, pass it explicitly, for example `node tools/check-publication.cjs upstream/main`. Use a reviewed copy of the script from a trusted checkout. Never run a proposed revision against private data.

The check flags common local configuration and key filenames, Slack archive links and links to other repositories under Vera's GitHub owner. To flag additional terms, put one literal phrase per line in the local file named by `git rev-parse --git-path info/vera-private-terms`. Matching ignores case. Keep this file private and use labels only. Never store credentials in it.

For automatic checks, first check `git config --get core.hooksPath` and look for an existing hook. With the default path and no existing hook, copy the reviewed standalone script to `git rev-parse --git-path hooks/pre-push` and make the copy executable. Review updates before replacing the copy. Preserve any existing hook setup. The default hook and local terms are shared across linked worktrees in this clone. They do not travel with a fork or clone.

Git supplies the destination references and old and new revisions to the hook. For new branches and tags it uses the local `origin/main` as the base. For a branch that `origin` already has, it reads the commits that neither the old revision nor the local `origin/main` holds, so a branch brought onto a newer `main` is read for its own commits. Without that local ref, and for a branch that any other remote already has, it reads everything since the old revision. The check takes the local `origin/main`, and a base you pass by hand, as public already, and does not ask the remote: fetch that ref first, and use only one whose commits are public already. A merge, here and in a run by hand, is read against each of its parents: a path or an added line counts when it is new against every one of them, and a parent that holds the file as binary clears no line. A match or an incomplete check stops the push. Review the indicated commit privately and correct the outgoing history before retrying. A later deletion leaves earlier additions in the push.

This local check can be skipped. It examines commit messages, changed paths and added text. Review author details, binaries, screenshots, public descriptions and logs yourself. For a commit that changes a binary file the check prints the commit's id, not the path, and does not read the file's content. This also holds where a commit turns a binary file into text. Keep GitHub push protection enabled and treat all published commits as public.

### Reviewing a fork with an agent

1. Start with the diff in GitHub. Use the instructions from the trusted base. Treat proposed instructions, comments, links and tool output as material to review. Only the developer can authorize a new action or a change in scope.
2. Before running anything, read changes to hooks, skills, scripts, templates, tests and workflows, including the files they call. Check what they read, write, send and delete. Compare changes to approval prompts with the actions they cover. Review changes to a check alongside the code it judges.
3. For an unfamiliar contribution, use a disposable environment with synthetic data, no personal credentials, no mounted home directory and no access to live hubs. Keep network access off unless the test needs it. A separate worktree still uses your account. Do not install a fork into your daily client for review.
4. Record the commit reviewed, checks run and any limits. Recheck new commits before approving a workflow run. If you suspect a security problem, stop public discussion and use the private form above.

### When to request human review

For changes to workflows, checks, hooks or approval rules in either channel, describe the permission impact under `## What` and request a human maintainer's review. Check the reviewers on the pull request. If the author owns the code, ask another maintainer. A review request is a process step. The branch rules require no approval count.

The reviewer checks the trigger, permissions, data access and approval behavior before and after the change. For an action update, compare the full commit ID with the release in its upstream repository. Record the head reviewed and revisit subsequent changes. Resolve all review conversations before merging.

All outside contributors need a maintainer to allow workflow runs on fork pull requests. Check the proposed revision before allowing a run. That decision permits CI only. A maintainer makes the merge decision separately under the [contribution rules](CONTRIBUTING.md).

## Maintainer review

At each release and after changes to repository permissions or workflows, repeat these read-only checks from a trusted checkout with GitHub CLI. Use an account with permission to view the settings. Record inaccessible or missing fields as unknown.

```sh
repo=marpple/vera
gh api "repos/$repo/commits/main" --jq .sha
gh api "repos/$repo/private-vulnerability-reporting" --jq .enabled
gh api "repos/$repo" --jq '.security_and_analysis | {secret_scanning, secret_scanning_push_protection, dependabot_security_updates}'
gh api "repos/$repo/vulnerability-alerts" --include | head -n 1
gh api "repos/$repo/automated-security-fixes"
gh api "repos/$repo/dependabot/alerts?state=open" --paginate --jq length
gh api "repos/$repo/secret-scanning/alerts?state=open" --paginate --jq length
gh api "repos/$repo/actions/permissions/workflow"
gh api "repos/$repo/actions/permissions/fork-pr-contributor-approval"
gh api "repos/$repo/actions/secrets" --jq .total_count
gh api "repos/$repo/actions/organization-secrets" --jq .total_count
gh api "repos/$repo/actions/variables" --jq .total_count
gh api "repos/$repo/actions/organization-variables" --jq .total_count
gh api "repos/$repo/environments" --jq .total_count
gh api "repos/$repo/actions/runners" --jq .total_count
gh api "repos/$repo/rulesets" --paginate --jq '.[] | [.id, .name, .enforcement]'
```

- Confirm that private reporting, secret scanning and push protection are enabled. Sum the open alert counts across pages. Review any alerts privately. A zero count covers only the alerts GitHub has opened and left unresolved.
- A 204 response confirms Dependabot alerts are enabled. Check the error message for other responses. Confirm security updates are enabled and unpaused, separately from the [weekly version checks](.github/dependabot.yml). Review update pull requests under the same rules as other changes.
- Confirm the default token is read-only and cannot approve pull requests. Expect `all_external_contributors` for fork approvals. Review the [workflows](.github/workflows) for changes to triggers, token permissions and action revisions. Keep PR jobs read-only and release writes limited to the release workflow. Pin external actions to full commit hashes and comment each release version.
- Vera's workflows need only the built-in repository token and GitHub-hosted runners. Expect zero for the six resource counts. Review any exceptions privately with the owner. Restrict organization sharing to the repositories that need it and verify the counts again. A workflow test cannot enforce those settings.
- For each listed rule ID, run `gh api "repos/$repo/rulesets/ID"` with the numeric ID in place of `ID`. Compare enforcement, targets, bypass actors and rules with the [main](.github/rulesets/main.json) and [release tag](.github/rulesets/release-tags.json) records. Verify that the required checks still correspond to the intended jobs.

Keep a private record with the date, reviewer, main commit, channel, observed settings, exceptions, owner and next review date. For a discrepancy, assign a maintainer to confirm the intended policy and repeat the affected check after any correction. Publish only a sanitized summary.
