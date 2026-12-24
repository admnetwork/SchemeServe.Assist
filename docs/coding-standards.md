---
type: Standard
title: Coding Standards
description: Baseline coding standards for this project — principles, rule levels, and stack-specific conventions.
tags: [standards]
timestamp: 2026-11-26T00:00:00Z
---

# Coding Standards

This document defines the baseline coding standards for this project. It is intentionally opinionated but pragmatic. The goal is not perfection, but readable, maintainable, and predictable code that a team can collaborate on over time.

These standards apply to all code in this project unless the team has explicitly agreed on documented deviations.

## Why this exists

This document defines a shared baseline so codebases don't diverge over time, making collaboration and movement between projects harder. These standards are not intended to enforce purity at the expense of delivery speed. They exist to promote consistency and predictability while allowing pragmatic decisions when needed.

## Rule Levels

**Must**
Mandatory rules enforced through tooling or code review. Breaking a Must rule requires a clear justification.

**Should**
Default expectations. Exceptions are allowed but should be intentional and rare.

**May**
Optional guidance and stylistic preferences.

## Principles

### Readability

* Code should be easy to read and understand by other developers.
* Consistency is preferred over personal style.

### Maintainability

* Code should be easy to change and safe to evolve over time.

### Collaboration

* Enable engineers to work across codebases with minimal friction or retooling.

### Error Prevention

* Reduce bugs and security issues.
* Make error cases explicit and visible.
* Prefer patterns that eliminate entire classes of bugs.

### Testability

* Code should be testable using both unit and end-to-end tests.

## Language & Types

The project is TypeScript in `ss-assist-app/`. The rules below come from the slice 0 spec and the code. No linter runs. `tsc` and review enforce them.

**Must**

* Keep `strict: true` in `tsconfig.json`. `pnpm build` and `pnpm typecheck` run `tsc --noEmit`.
* Do not use `any`. Use `unknown` for data from outside, and narrow it with a type guard, as `hasShape` in `src/domain/validate-proposal.ts` does.
* Code in `src/domain` imports nothing from `src/client`, `src/worker`, or `src/ui`. `src/domain/imports.test.ts` checks this rule.
* Do not use the non-null assertion `!` outside tests.
* Pin each direct dependency in `package.json` to an exact version. The copy to the Workers repo installs with npm, and exact versions limit the drift from pnpm.
* `package.json` scripts do not call `pnpm`, so that they also run under npm in the copy.

**Should**

* Use a union of string literals for a closed set, such as `ApiFailureKind` in `src/client/api.ts`. Do not use a TypeScript `enum`.
* Mark a constant table `as const` or `Readonly`, as `src/domain/environments.ts` does.

## Naming

**Should**

* Name things by domain concept: `Proposal`, `Source`, `Step`, `Session`. Do not name them by implementation detail.
* Name a module file in kebab-case, such as `validate-proposal.ts` and `cookie-session.ts`.
* Name a React component file after the component, in PascalCase, such as `Proposal.tsx`. Name a hook file after the hook, such as `useLoop.ts`.
* Name a test file after the file or the behaviour that it tests, with `.test` before the extension.
* Name a CSS class in block, element, and modifier form, such as `panel--context` and `divider__grip`.

## Functions

**Should**

* Make the return type show each failure. Each method of the client from `createApiClient` returns `ApiResult<T>`, which is `{ ok: true, ... }` or `{ ok: false, kind }`.
* Take a dependency with an effect, such as `fetch` or storage, as a parameter or a prop. Tests then give a double. See [Testing Patterns](/docs/testing-patterns.md).
* Return early when a check fails, as the client in `src/client/api.ts` does for each refusal.

## Error Handling

**Must**

* Return a typed result for an expected failure, such as an unknown API base, a read-only session, or a 401. Examples: `ApiResult` in `src/client/api.ts`, `AccessResult` in `src/worker/access.ts`.
* Throw only for a broken rule, such as a stale session. `assertCurrent` in `src/client/session.ts` throws `StaleSessionError`.
* A validator returns issues and never throws. `validateProposal` returns a `validate:shape` issue for malformed input.
* An error message that a person or a log can see holds fixed text only. It never holds a token, record values, platform text, or model text. See `ModelError` in `src/worker/model.ts`.
  * Exception: a save issue holds Core's validation message for scheme configuration. The UI renders it as plain text only, and no log gets it. See `SaveIssue` in `src/client/question-sets.ts`.
  * Exception: an invalid question of the validation check holds Core's validation text. The UI shows it as plain text only. No log and no storage gets it. See `InvalidQuestion.message` in `src/domain/quote/dry-run.ts` and `Decision.coreMessage` in `src/domain/ingest/resolve.ts`.
  * Exception: the reason of a duplicate change is model text. Part 2 of a scheme-edit proposal shows it under the label "Assist says", so the person knows that the model wrote it. The UI renders it as plain text only, and no log gets it. See `AssistSays` in `src/ui/SchemeEditParts.tsx` and `PlainEdit` in `src/ui/scheme-edit-proposal.ts`.
  * Exception: the reason of a change problem holds identifiers from the parsed change of the model. Examples are a form name, a page id, an option key, a risk group name, and an insurer name. It holds no question text, option value, or reason text of the model. It shows at most 80 characters of each identifier, with a mark when it cuts one. The UI renders it as plain text only, and no log gets it. See `problemText` in `src/ui/change-problems.ts`.
  * Exception: a specification build shows reasons that are model text. The first one says why a section is on no page. The second one says why the model did not build a part of a section. The third one says why it did not correct a fault. The UI shows them under the label "Assist says", as plain text only, and no log gets them. See `src/ui/build/SpecPlan.tsx` and `src/ui/build/SpecBuild.tsx`.

**May**

* A module may throw inside itself when its caller catches the error and maps it to a typed result. `src/worker/model.ts` throws `ModelError`, and `src/worker/routes/act.ts` catches it and returns a status and a body.

## Framework-Specific Rules

### React

**Should**

* Use function components and hooks. No global state library is in use.
* Keep one main component in each file. A file may also hold small components that only it uses, as `Proposal.tsx` does.
* Keep state that must survive a remount above the component that remounts. `LoopWorkspace` holds `useLoop` above `Workspace`, so the draft survives the dock switch.

### Styling

**Must**

* Colours and fonts come from the tokens in `src/ui/tokens.css`. No other CSS file holds a hex or `rgb()` colour.
* The CSP sets `style-src 'self'`. Do not add a `<style>` element or a stylesheet from another host.

**Should**

* Do not use the `style` prop. The one exception is a size that code computes. `Workspace.tsx` sets the panel widths this way.

### Workers

**Must**

* The Worker never calls SchemeServe, except to post usage events in `src/worker/usage/arden-sink.ts`. See CLAUDE.md, Key Coding Rules.
* Keep every model call behind the adapter in `src/worker/model.ts`.
* Keep `wrangler.toml` valid for `dev`, `labs`, `beta`, and `live`. `src/worker/config.test.ts` checks it.

### Comments and UI text

**Must**

* Write comments and UI text in the style of `.agent/skills/asd-ste100/SKILL.md`.

## Style

**Should**

* Import a type with `import type` or an inline `type` marker, as `src/ui/Proposal.tsx` does.
* Prefer a union of string literals to an `enum`. See Language & Types.
* No formatter or linter is installed. Keep the style of the file that you change.

## Accessibility

**Should**

* Use a native `<button type="button">` for an action. A blocked action uses `disabled` and `aria-disabled="true"`, as `ConfirmBox.tsx` does.
* Give each panel a landmark name with `aria-label`, as `Workspace.tsx` does.
* Show a focus ring with `:focus-visible`. `tokens.css` sets it for each interactive element.
* Announce a new message with a live region. The message list uses `role="log"`.

## Scope Exceptions

**May**

* Prototypes, spikes, and experimental code may deviate from these standards.
* Test setup and mocks may be more permissive where strictness would reduce clarity.

## When to Bend the Rules

These standards define the default way code should be written on this project. They are not intended to block delivery or prevent sensible trade-offs.

**Bending a rule may be appropriate when:**

- Strict adherence would significantly increase complexity without improving clarity or safety.
- A third-party library or framework makes a rule impractical or counterproductive.
- Performance constraints require a deviation that is well understood and measured.
- Short-lived code (such as experiments or migrations) would become harder to read or reason about if forced to conform.

**When a rule is bent:**

- The deviation should be intentional, not accidental.
- The reason should be clear from the surrounding code, comments, or pull request context.
- The impact should be limited in scope and not set a precedent for unrelated code.

If bending a rule becomes common or broadly useful, it may indicate that the standard itself should be revisited.

## Pre-existing Code

These standards apply primarily to new code and to areas of the codebase that are actively being developed.

Pre-existing code may continue to follow older patterns and conventions. This applies where changing them would be risky, time-consuming, or out of proportion to the work being done.

**When working in existing code:**

- Changes should respect the surrounding style and patterns to avoid unnecessary inconsistency.
- Engineers are encouraged to improve alignment with these standards when it can be done safely and without significantly expanding the scope of work.
- Incremental improvements are preferred over large-scale rewrites.

**If time and context allow, pre-existing code should be updated to follow current standards, particularly when:**

- Touching error handling, data boundaries, or domain modeling.
- Changing logic that is already being refactored or extended.
- Improving test coverage or fixing bugs in areas with known weaknesses.

These updates should be proportional to the task at hand and not block delivery. The intent is gradual convergence over time, not immediate uniformity.

---

## Ownership

This document is owned and maintained by Nic Anderson.

Updates and changes should be proposed via pull request and shared through the team's usual discussion channel to ensure visibility and discussion.

The goal of changes is to improve clarity, consistency, and long-term maintainability. Contributors are encouraged to explain the motivation behind proposed updates and consider their impact on other teams.

If consensus cannot be reached within a pull request, escalate to whatever regular alignment forum this team uses, if any. The document owner has final responsibility for decisions on disputed changes, with the aim of keeping standards consistent while supporting effective delivery.
