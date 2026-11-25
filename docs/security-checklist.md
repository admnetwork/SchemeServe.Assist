---
type: Standard
title: Security Checklist
description: Security review checklist for this project — rendering, auth, untrusted data at boundaries, secrets, and dependencies.
tags: [standards, security, review]
timestamp: 2026-11-25
---

# Security Checklist

Used by the Security axis of `.agent/skills/code-review-and-quality/SKILL.md` and `/review`. Every item is a **Must** unless marked otherwise. This file ships empty — fill in each section with this project's actual checks as they're established; `update-docs` is the skill for adding to it.

- [Rendering and XSS](#rendering-and-xss)
- [Auth and access control](#auth-and-access-control)
- [Untrusted data at boundaries](#untrusted-data-at-boundaries)
- [Secrets and sensitive data](#secrets-and-sensitive-data)
- [Dependencies](#dependencies)

## Rendering and XSS

<!-- e.g. rules for dangerouslySetInnerHTML / innerHTML, URL construction from untrusted input, route-param handling -->

## Auth and access control

<!-- e.g. how role/permission checks are enforced, and where (client vs. server) -->

## Untrusted data at boundaries

<!-- e.g. how external data (API responses, query strings, storage, webhooks) is validated before use -->

## Secrets and sensitive data

<!-- e.g. where credentials come from, what must never be logged or committed, incident response for a leaked credential -->

## Dependencies

<!-- e.g. how new dependencies are vetted, audit tooling used, version-pinning policy -->
