---
okf_version: "0.1"
---

# Docs Index

Catalog of all pages in this wiki. Read this first when answering a query, then drill into the relevant pages. See `documentation-system.md` for the format (OKF) and `update-docs`/`query-docs` for how to add to or search this index.

## Project

* [Rewrite Brief](rewrite-brief.md) - Decisions, the load-act-apply contract, what carries over from ss-intent-assistant, what is dropped, the proposed slice order, and the open decisions for the SchemeServe Assist rewrite.
* [Core Contract Questions](core-contract-questions.md) - SchemeServe API contract questions that the experiment could only probe or guess, now answerable from the SchemeServe.Core source, grouped by the slice that needs them.

## Specs and plans

* [Spec: Slice 0, the skeleton](specs/doing/slice-0-skeleton.md) - The Worker package, both sign-in modes, the session and environment binding, and the model adapter. Also the proposal contract, the workspace frame, an echo loop, and a deploy to dev by copy.
* [Plan: Slice 0, the skeleton](specs/doing/slice-0-skeleton-plan.md) - Ordered tasks with acceptance criteria and checkpoints for slice 0. The package, the access check, both sign-in modes, the frame, the echo loop, and the deploy by copy.
* [Spec: Model Analysis](specs/doing/model-analysis.md) - Which model does which task in Assist, and how Clef decision calls fit beside GLM 5.3 generative calls. Also the evaluation sets for each task, and the platform limits that shape slicing. Draft for Nic's review.
* [Spec: Slice 1, the domain library](specs/doing/slice-1-domain-library.md) - Question-set types from Core's contract, a parser for the Core response, the name index, and the first checks. In the UI, open a scheme, choose the saved or the published question set, and see its pages, questions, and check results. No writes.
* [Spec: Slice 2, scheme edit](specs/doing/slice-2-scheme-edit.md) - The first write. GLM 5.3 proposes one change to a question set from words. Code applies, checks, and diffs it. One Confirm saves, reads back, and publishes, with Publish as a step that the person can leave out.
* [Plan: Slice 2, scheme edit](specs/doing/slice-2-scheme-edit-plan.md) - Ordered tasks with acceptance criteria and checkpoints for slice 2. The new checks, the five operations, apply, diff, read-back, the write routes, the act task, the proposal in the UI, Confirm with save, and Publish.
* [Plan: Slice 1, the domain library](specs/doing/slice-1-domain-library-plan.md) - Ordered tasks with acceptance criteria and checkpoints for slice 1. Question-set types and parser, find and open a scheme, the question-set tree, the check runner, the fail and warn checks, and the docs.

## Architecture & Structure

* [AI Workflow](ai-workflow.md) - How the `.agent/` skills, commands, and hooks work together to drive AI-assisted development from spec to shipped PR.
* [Documentation System](documentation-system.md) - How `docs/` is structured using OKF, how to query existing docs, and how to add or update a doc.
* [Harness Maintenance](harness-maintenance.md) - Why the harness drifts from the project it lives in, what the two tiers of drift mean, and when each one is checked.

## Coding

* [Coding Standards](coding-standards.md) - Baseline coding standards for this project — principles, rule levels, and stack-specific conventions.
* [Testing Patterns](testing-patterns.md) - Testing patterns for this project — where tests live, mocking, fixtures, and the Prove-It pattern for bug fixes.

## Quality & Review

* [Security Checklist](security-checklist.md) - Security review checklist for this project — rendering, auth, untrusted data at boundaries, secrets, and dependencies.
* [Performance Checklist](performance-checklist.md) - Performance review checklist for this project — re-render/recompute discipline, request patterns, list handling, and bundle/artifact impact.

## Git & Workflow

* [Trunk-Based Development](trunk-based-development.md) - Rules and workflow for integrating code frequently into trunk via short-lived branches.

<!-- Add sections here as project-specific docs are written (architecture, data patterns, UI conventions, etc.) — see update-docs. -->
