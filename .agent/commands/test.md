---
description: Run TDD workflow — write failing tests, implement, verify. For bugs, use the Prove-It pattern.
---

Follow the test-driven-development skill (read `.agent/skills/test-driven-development/SKILL.md`).

If the `query-graphify` skill is enabled for this project (see `.agent/harness.config.json` → `optionalSkills.graphify`), invoke it with the component or function name before writing tests to understand its real dependency surface — this surfaces what needs mocking and which god nodes are in the neighbourhood.

Run a few test files directly. Other sessions share this machine. So run the full suite, a type check, or a build only through `.agent/tools/run-heavy.sh -- <command>`. For the rule, see "Check the Machine Before a Heavy Command" in `.agent/skills/incremental-implementation/SKILL.md`.

For new features:
1. Write tests that describe the expected behavior (they should FAIL)
2. Implement the code to make them pass
3. Refactor while keeping tests green

For bug fixes (Prove-It pattern):
1. Write a test that reproduces the bug (must FAIL)
2. Confirm the test fails
3. Implement the fix
4. Confirm the test passes
5. Run the full test suite for regressions, through `run-heavy.sh`. A sub-agent does not do this step. It runs the tests of the files that it changed, by name

For browser-related issues, follow the "Browser Testing with DevTools" section of the test-driven-development skill to verify at runtime.
