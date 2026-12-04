---
name: asd-ste100
description: Apply ASD-STE100 writing principles to every response and all new or edited English prose in this repo.
---

# ASD-STE100 for this harness

Use this skill for every task. Apply these rules before you send or save English prose.
This includes chat, progress reports, questions, plans, reviews, docs, comments, commit messages, PR text, and instructions for other agents.
Include this skill's path in any task you delegate. Require the receiving agent to read it.
If the delegated task writes prose, name the linter in the brief. Require 0 hard violations before the agent saves or returns the text.

## Writing rules

- Use one meaning for each term. Use the same term for the same thing throughout an output.
- Use plain words. Use a verb to describe an action, such as "check" instead of "perform a check".
- Use active voice for instructions. Name the person, component, or tool that does the action.
- Use passive voice in descriptions only when the actor is unknown or has no effect on the meaning.
- Use imperative verbs for instructions. Use simple present, simple past, or simple future for descriptions.
- Avoid continuous and perfect verb forms when a simple form preserves the meaning.
- Use an "-ing" form only when a technical term needs it, such as "rating".
- Give one instruction per sentence. Put a condition before the instruction it controls.
- Limit each instruction sentence to 20 words. Limit each descriptive sentence to 25 words.
- Give each sentence one main topic. Give each paragraph one topic and no more than six sentences.
- Keep the subject, verb, and necessary articles. Do not omit words just to meet a length limit.
- Avoid groups of more than three nouns. Use a preposition to show the relationship.
- Avoid phrasal verbs when a plain verb gives the same meaning. Use "find" instead of "look up".
- Do not use semicolons in prose. Split the sentence.
- Use numbered lists for sequences. Use bullets for separate conditions or items when they help the reader.
- Remove filler, metaphors, promotional claims, and invented terms. State the result and the evidence directly.

## Preserve meaning and exact text

Preserve every fact, number, unit, condition, exception, negation, and scope limit.
Keep distinctions between "must", "should", "may", and "can".
Keep uncertainty. For example, "The request may have failed" must not become "The request failed".
When a simple tense loses information, express that information in a separate sentence if possible.
If no faithful rewrite meets a rule, preserve the meaning. Explain a material departure briefly when the reader needs it.

Keep code, commands, paths, URLs, identifiers, schema keys, direct quotations, and external data exact.
Apply these rules to new comments, docstrings, and human-readable strings within code.
Preserve required syntax and existing contracts, including Conventional Commit prefixes and structured output formats.
Do not rewrite existing content outside the requested task.

Use the project's own glossary and UI labels when they exist.

Keep necessary technical terms. Define an unfamiliar term at first use when the reader needs the definition.
Do not rename a product concept or UI label to avoid a technical word.

## Check each output

Before you send or save prose:

1. Check sentence lengths, voice, verb forms, noun groups, and punctuation.
2. Check that terms stay consistent and each instruction names a clear action.
3. Compare the result with the intended meaning. Restore any missing facts, conditions, or uncertainty.
4. Remove filler and fix any remaining ambiguity.

Keep this check internal unless the user requests an explanation.

## Run the linter

A linter checks the structural rules of this skill. This repo does not copy it. All projects on a machine share one copy.

- Path: `~/.claude/skills/asd-ste100/scripts/ste-lint.py`
- Override: set the `STE_LINT` environment variable to a different path.
- Source: [asd-ste100-skill](https://github.com/danyuchn/asd-ste100-skill), MIT license.

Run it on one or more files:

```bash
python3 "${STE_LINT:-$HOME/.claude/skills/asd-ste100/scripts/ste-lint.py}" <file...>
```

Add `--json` for structured output. To lint text that has no file, such as a PR body, pipe the text to the linter on stdin.
The linter exits 1 when the number of hard violations is more than `--baseline`. The default baseline is 0.
Advisory findings, such as passive voice and compound tenses, never fail the run. Fix them when the fix keeps the meaning.

Before you save or commit a doc, spec, plan, or shared text:

1. Run the linter on the text.
2. Fix each hard violation.
3. Run the linter again. Continue until it reports 0 hard violations.

Do not raise `--baseline` and do not use `--disable` to make a text pass.
The one exception is the `/ship` prose step. It sets the baseline of a file to its hard count at the merge base. So a branch blocks only on the violations that it adds.
If the script is missing, stop and tell the user. Do not report a pass.
Give the user the install command from the linter's README:

```bash
git clone https://github.com/danyuchn/asd-ste100-skill ~/.claude/skills/asd-ste100
```

The linter does not find repetition. After the linter passes, read the text for facts stated more than once. Keep each fact in one place.
For a rewrite request, return the revised text in the requested format.
For other tasks, answer the task normally with these rules. Do not add a compliance announcement to each response.

## Scope and verification limit

These are mandatory harness instructions for agents that read this repo's rules.
They do not automatically enter application prompts or check runtime output.
This skill gives writing guidance. It does not prove full ASD-STE100 compliance.
Full verification also needs the official dictionary and its restrictions on meanings and parts of speech.
Do not claim that a text complies with the full standard unless those checks occur.
A linter run with 0 hard violations does not prove compliance either.

This repo owns this summary. It does not copy the reference skill or reproduce the official dictionary.
The reference skill informed the scope and the need to preserve meaning.

- [Reference skill supplied by Nic](https://github.com/danyuchn/asd-ste100-skill)
- [Official ASD-STE100 source](https://www.asd-ste100.org/)
