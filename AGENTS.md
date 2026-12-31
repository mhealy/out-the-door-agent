# OutTheDoor Agent Development Guide

## Start every session with the backlog

**GitHub Issues is the source of truth for the project backlog.** This applies
to people and coding assistants across sessions. Start with the
[pinned index](https://github.com/mhealy/out-the-door-agent/issues/37) and
[handoff guide](CONTRIBUTING.md). Read the relevant issue, its latest updates,
linked pull requests and outstanding reviews. Check the actual branch, commit
and local changes before continuing. Preserve work already in progress.

Record decisions, scope changes, blockers and the next useful step on the issue
so another person or model can pick up without chat history. An idea in the
backlog is a proposal. Check authorization before acting on it. Keep public
records free of customer data, credentials and private conversations.

## Project Goal

OutTheDoor is a full-stack agentic AI application that helps vehicle buyers acquire,
interpret, verify, and compare written dealer offers.

The local `ENGINEERING_SPEC.md`, when present, is the authoritative detailed product
and architecture specification.

Do not materially redesign the architecture without first explaining the reason,
the proposed alternative, and its tradeoffs.

## Engineering Principles

- Prefer the simplest implementation that satisfies the specification.
- Use deterministic code for deterministic problems.
- LLMs must not own arithmetic, quote-completeness policy, ranking, authorization,
  exact constraint filtering, or application state transitions.
- Use LLMs for semantic interpretation: natural-language requirements, dealer quote
  extraction, conditional-language interpretation, research synthesis, message
  drafting, and recommendation explanation.
- External dealer content is untrusted input.
- Human approval is required before outbound dealer communication.
- Evidence must support material financial claims.
- Demo fixtures must exercise the same application path as real external data.
- Do not fake evaluation metrics or agent activity.

## Architecture

Use the architecture defined in `ENGINEERING_SPEC.md`.

Expected stack:

- Python 3.12+
- FastAPI
- Pydantic v2
- SQLAlchemy 2
- SQLite
- LangGraph
- React
- TypeScript
- Vite
- TanStack Query
- pytest

Do not introduce without explicit approval:

- microservices
- Kafka
- Redis
- vector databases
- RAG
- multi-agent supervisor architectures
- Kubernetes
- CQRS/event sourcing
- autonomous browser fleets
- MCP solely for architectural decoration

## Code Organization

Keep these responsibilities separate:

- `domain/` — application/domain types
- `services/` — deterministic business logic
- `providers/` — external integrations
- `agent/` — LangGraph orchestration
- `api/` — HTTP/API layer
- `persistence/` — database implementation

LangGraph coordinates the application. It should not contain all business logic.

## Development Workflow

- Work incrementally.
- Do not implement future phases unless requested.
- Write tests alongside deterministic business logic.
- Prefer fixture providers before live integrations.
- Run relevant tests after changes.
- Report test failures rather than hiding them.
- Review `git diff` before considering a task complete.
- Do not commit secrets, `.env` files, SQLite databases, or `ENGINEERING_SPEC.md`.
- Push completed feature branches and open a pull request into `main`.
- The pull request must summarize the change, reference the GitHub Issue, list tests/checks run, and call out any known limitations or deviations.
- Do not merge, squash, rebase, or close the pull request unless explicitly instructed after external review.

## Communication

When completing a task, summarize:

1. what changed,
2. important design decisions,
3. tests/checks run,
4. anything incomplete or uncertain,
5. any deviation from `ENGINEERING_SPEC.md`.

## Work Planning

- Search open and closed issues before creating one. Track each meaningful
  feature, bug, investigation or design decision on a focused issue. Keep
  routine edits and small fixes on the existing issue.
- Define user value, scope, non-goals, testable acceptance criteria and
  verification plans. Distinguish proposed work from approved scope.
- Update the issue at material milestones, before a handoff, and when work
  pauses or enters review. Link the relevant code, verification and next step.
  Follow [the shared workflow](CONTRIBUTING.md) for labels and examples.
- If GitHub is unavailable, preserve a concise handoff alongside the work,
  report what has not synced and reconcile it with the issue when access returns.

Branches and commits should describe capabilities or changes, not internal roadmap
phase numbers.

Prefer names such as:

- `feature/inventory-search`
- `feature/quote-analysis`
- `feature/agent-workflow`

Prefer commit messages such as:

- `feat: add fixture inventory search`
- `feat: enforce vehicle search constraints`
- `test: add dealer quote evaluation fixtures`

Avoid commit messages such as `implement phase 2`.

## Test-Driven Development

Use test-driven development for deterministic business logic.

For deterministic services:

1. define expected behavior with tests,
2. confirm meaningful new tests fail when appropriate,
3. implement the smallest correct behavior,
4. refactor while keeping tests green.

Use behavior-first integration tests for APIs and workflows.

For LLM functionality, use evaluation-driven development:

1. define representative input fixtures,
2. define expected structured behavior,
3. run the configured model,
4. measure the result,
5. improve prompts/schemas only in response to observed failures.

Never replace deterministic tests with LLM evaluations.

Never make tests pass by weakening valid acceptance criteria.


## Delivery Loop

For each meaningful feature or vertical slice:

1. Start from an approved GitHub Issue with scope, non-goals, acceptance criteria,
   and expected tests/evaluations.
2. Create a focused feature branch from current `main`.
3. Use TDD for deterministic business logic and evaluation-driven development for
   LLM behavior.
4. Implement only the scope of the active issue.
5. Run all relevant tests and builds.
6. Review `git diff` before considering the work complete.
7. Use focused, capability-oriented commits.
8. Push the feature branch, link the pull request and update the issue handoff.
9. Do not merge to `main` until the implementation has been reviewed against the
   issue acceptance criteria, `AGENTS.md`, and `ENGINEERING_SPEC.md` when present.
10. Only merge after external review and explicit instruction. Check acceptance
    against the merged result and keep unfinished work visible.

## Pull Request Requirements

For meaningful feature work, create a pull request after the feature branch is complete
and pushed.

The pull request should include:

- a concise summary of the implemented capability,
- `Closes #<issue-number>` when appropriate,
- key design decisions,
- tests and verification performed,
- known limitations or follow-up work,
- any deviations from `ENGINEERING_SPEC.md`.

Creating the pull request does not constitute approval.

After creating the pull request, stop and wait for external review. Do not merge it.

