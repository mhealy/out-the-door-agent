# Picking up work on OutTheDoor

GitHub Issues is our shared backlog. Start at [the pinned index](https://github.com/mhealy/out-the-door-agent/issues/37). The goal is for a new contributor or coding assistant to resume from GitHub and the checkout, even if the chat is gone.

## Start a session

1. Read [AGENTS.md](AGENTS.md) for engineering and delivery rules. Check the current branch, its last commit and any local work.
2. Search open **and closed** issues for the topic. Read the issue, last handoff, linked pull requests, outstanding feedback and checks. Verify the actual diff before assuming a feature has shipped.
3. Continue the agreed work. If a new request changes direction, record the decision and why. For a new feature, bug or investigation, [open a focused issue](https://github.com/mhealy/out-the-door-agent/issues/new/choose). Put related small changes on the existing issue.

With GitHub CLI, start from this checkout and replace the example numbers with the issue and PR you are working on.

```sh
git status --short --branch
git log -1 --oneline
gh issue view 37 --json title,body --jq .body
gh issue list --state all --search "buyer garage"
gh issue view 28 --json title,state,labels,body,comments,url
gh pr list
gh pr view 29 --json title,body,headRefName,headRefOid,comments,reviews,statusCheckRollup,url
```

## Keep the backlog accurate

Use one work status on each active issue. Keep other labels such as `bug` and `documentation`.

| Status | Meaning |
| --- | --- |
| `proposed` | A candidate with a problem or question to resolve. |
| `ready` | The scope is approved and the next step is known. |
| `in progress` | Work has started. Link the branch once pushed. |
| `blocked` | A specific dependency or decision prevents the next step. State what would unblock it. |
| `in review` | A linked pull request is awaiting review. |

Keep the problem, scope, non-goals and acceptance checklist in the issue body. Include a reproduction for a bug and the expected tests or evaluation for any substantive change. Record important changes in direction and evidence as the work progresses. Link independent follow-ups instead of quietly expanding the original task.

Use `Refs #123` for partial work. Reserve `Closes #123` for a PR into the default branch that satisfies the whole issue. Keep issues open through review. After a merge, verify the result and keep unresolved acceptance criteria visible. If an idea is declined, record why so a later conversation can take that decision into account.

## Leave a handoff

At a meaningful checkpoint, pause or review, update the issue with what changed. Use a dated section in the body or a short comment. Keep earlier decisions and other contributors’ notes intact.

```md
### Handoff · YYYY-MM-DD
- Decision and reason
- Branch, commit and PR
- What passed, what failed and what remains untested
- Open risk, dependency or decision
- Next action and the acceptance criterion it addresses
```

Use public links and synthetic examples. Omit buyer documents, email text, personal information, private environment links, credentials and chat transcripts. An issue or label alone never authorizes access to private accounts, a paid service, a message, a deployment or a merge.

If GitHub is unreachable, keep the same handoff with the work, tell the requester that it is pending, and sync it when access returns.
