---
type: Standard
title: Coding Standards
description: Baseline coding standards for this project — principles, rule levels, and stack-specific conventions.
tags: [standards]
timestamp: 2026-11-25
---

# Coding Standards

This document defines the baseline coding standards for this project. It is intentionally opinionated but pragmatic. The goal is not perfection, but readable, maintainable, and predictable code that a team can collaborate on over time.

These standards apply to all code in this project unless the team has explicitly agreed on documented deviations.

## Why this exists

This document defines a shared baseline so codebases don't diverge over time, making collaboration and movement between projects harder. These standards are not intended to enforce purity at the expense of delivery speed — they exist to promote consistency and predictability while allowing pragmatic decisions when needed.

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

<!-- e.g. strictness settings, null/undefined vs. option-type policy, generics/any policy -->

## Naming

<!-- e.g. casing conventions, file naming, naming things by domain concept vs. implementation detail -->

## Functions

<!-- e.g. signature honesty (return type reflects failure modes), early-return policy, parameter-object thresholds -->

## Error Handling

<!-- e.g. how errors are represented and propagated, what must never be silently swallowed -->

## Framework-Specific Rules

<!-- fill in with this project's actual framework/library conventions (component patterns, state management, routing, styling) as they're established -->

## Style

<!-- e.g. destructuring, loop style, enum/union preferences, formatting/linting that isn't already enforced by tooling -->

## Accessibility

<!-- e.g. interactive-element, icon, and button conventions -->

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

Pre-existing code may continue to follow older patterns and conventions where changing them would be risky, time-consuming, or out of proportion to the work being done.

**When working in existing code:**

- Changes should respect the surrounding style and patterns to avoid unnecessary inconsistency.
- Engineers are encouraged to improve alignment with these standards when it can be done safely and without significantly expanding the scope of work.
- Incremental improvements are preferred over large-scale rewrites.

**If time and context allow, pre-existing code should be updated to follow current standards, particularly when:**

- Touching error handling, data boundaries, or domain modeling.
- Modifying logic that is already being refactored or extended.
- Improving test coverage or fixing bugs in areas with known weaknesses.

These updates should be proportional to the task at hand and not block delivery. The intent is gradual convergence over time, not immediate uniformity.

---

## Ownership

This document is owned and maintained by Nic Anderson.

Updates and changes should be proposed via pull request and shared through the team's usual discussion channel to ensure visibility and discussion.

The goal of changes is to improve clarity, consistency, and long-term maintainability. Contributors are encouraged to explain the motivation behind proposed updates and consider their impact on other teams.

If consensus cannot be reached within a pull request, escalate to whatever regular alignment forum this team uses, if any. The document owner has final responsibility for decisions on disputed changes, with the aim of keeping standards consistent while supporting effective delivery.
