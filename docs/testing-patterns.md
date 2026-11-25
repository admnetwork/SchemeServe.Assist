---
type: Guide
title: Testing Patterns
description: Testing patterns for this project — where tests live, mocking, fixtures, and the Prove-It pattern for bug fixes.
tags: [guide, patterns, testing]
timestamp: 2026-11-25
---

# Testing Patterns

- [Where tests live and how to run them](#where-tests-live-and-how-to-run-them)
- [Mocking external dependencies](#mocking-external-dependencies)
- [Managing test state and fixtures](#managing-test-state-and-fixtures)
- [Asserting on domain-specific value types](#asserting-on-domain-specific-value-types)
- [Builder helpers over shared fixtures](#builder-helpers-over-shared-fixtures)
- [The Prove-It pattern for bug fixes](#the-prove-it-pattern-for-bug-fixes)

This file ships mostly empty — fill in the stack-specific sections with this project's actual test setup as it's established; `update-docs` is the skill for adding to it. The Prove-It pattern below is stack-agnostic and kept as-is.

## Where tests live and how to run them

<!-- e.g. test file location/naming convention, the test command (see CLAUDE.md → Common Commands), how to run a single test -->

## Mocking external dependencies

<!-- e.g. how network calls, external services, or the framework's own primitives are mocked in tests -->

## Managing test state and fixtures

<!-- e.g. how shared/global state is reset between tests, fixture conventions -->

## Asserting on domain-specific value types

<!-- e.g. how to assert on this project's option/result/either-style domain types, if any -->

## Builder helpers over shared fixtures

<!-- e.g. prefer a `makeX({ ...overrides })` builder per domain type over one large shared fixture object, so each test states only what it varies -->

## The Prove-It pattern for bug fixes

Never fix a bug without a failing test first (see `.agent/skills/test-driven-development/SKILL.md`):

1. Write a test that reproduces the reported bug — it must fail against the current code.
2. Run it and confirm it fails (RED).
3. Commit the failing test on its own — this commit is the reviewable evidence that the test actually reproduces the bug.
4. Implement the fix.
5. Confirm the test now passes (GREEN), and that the full suite still passes.

The failing-test commit, kept separate from the fix, is what makes a bug fix reviewable rather than just trusted.
