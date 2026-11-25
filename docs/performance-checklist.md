---
type: Standard
title: Performance Checklist
description: Performance review checklist for this project — re-render/recompute discipline, request patterns, list handling, and bundle/artifact impact.
tags: [standards, performance, review]
timestamp: 2026-11-25
---

# Performance Checklist

Used by the Performance axis of `.agent/skills/code-review-and-quality/SKILL.md` and `/review`. Flag violations with severity proportional to user impact — a nit is not a Critical. This file ships empty — fill in each section with this project's actual checks as they're established; `update-docs` is the skill for adding to it.

- [Re-render / recompute discipline](#re-render--recompute-discipline)
- [Requests](#requests)
- [Lists and data volume](#lists-and-data-volume)
- [Bundle impact](#bundle-impact)

## Re-render / recompute discipline

<!-- e.g. state-subscription granularity, memoisation policy, where derived data is computed -->

## Requests

<!-- e.g. duplicate-fetch guards, parallel vs. sequential request patterns, pagination requirements -->

## Lists and data volume

<!-- e.g. pagination/virtualisation thresholds, stable list keys, loading-state patterns -->

## Bundle impact

<!-- e.g. lazy-loading policy, dependency size review, code-splitting for heavy/rarely-used views -->
