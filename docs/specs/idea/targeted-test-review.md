---
type: Guide
title: "Spec stub: Targeted unit test review"
description: A stub to continue the review of the unit tests with a finder script in place of a full read. It records where the first review stopped, the target lists, and the order of the next steps.
tags: [spec, idea, testing, review]
timestamp: 2026-12-24T00:00:00Z
---

# Spec stub: Targeted unit test review

Status: idea. Nic asked for this on 2026-12-24, after a first review with Fable 5.2. Not planned yet.
Sources: [Unit Test Review](../../reviews/unit-test-review.md), [ledger](../../reviews/unit-test-review-ledger.md), and [Which tests to run](../../testing-patterns.md#which-tests-to-run).

## What Nic wants to know

The suite has about 18,400 tests in 684 files. Do they assert good things, and do they catch errors?
The answer must not use a large share of the usage limits.

## Where the first review stopped

- The agent read 42 of 683 test files. For the other 641, it read only the test titles and the matcher names. The ledger marks those as not reviewed.
- It broke the source in 22 places, mostly in high-risk code. A test failed each time.
- It judged about 1% of the test definitions to be of low value.
- It stopped after 25 minutes, because one agent held about 700,000 tokens of context and read them again on each call.

This is good evidence for the high-risk code. It is not evidence for the files that nobody read.

## The target lists

`tools/test-review/targets.py` finds the places to read first. A place is a candidate, not a fault. The counts are from 2026-12-24.

| Name in the finder | What it finds | Places | Files |
|---|---|---|---|
| `loop-no-count` | Assertions in a loop over a result, with no check that the result has items | 165 | 94 |
| `computed-expected` | An expected value that a function of the product makes | 127 | 59 |
| `prompt-sentence` | A test that only checks that a prompt holds a sentence | 97 | 12 |
| `constant-copy` | A test that compares a constant with its own text | 88 | 40 |
| `computed-table` | An `each` table from a computed list, with no check that the list has items | 33 | 20 |
| `wall-time` | A limit on elapsed time, which can fail on a busy machine | 11 | 9 |
| `css-text` | A test that reads a CSS file as text | 10 | 9 |
| `real-wait` | A real wait of 100 ms or more | 10 | 5 |
| `reads-test-files` | A test that loads the whole source tree, test files included | 8 | 8 |
| `jsdom-not-needed` | A jsdom file with no sign that it uses a page | 5 | 5 |

Four of the five files in `jsdom-not-needed` parse HTML, so they do need jsdom. The fifth now runs in node. The real waits prove that nothing is sent during a delay, and they stay.

The finder cannot see a mock that is the only thing tested, or an important behaviour with no test. Steps 3 and 4 cover those.

## Results so far

| Date | List | Places read | Gaps in the tests | Faults in the product |
|---|---|---|---|---|
| 2026-12-24 | `computed-expected`, batch 1 | 42 | 9 | 0 |
| 2026-12-24 | `computed-table` and part of `loop-no-count`, by two automatic guards | all test files | 0 | 0 |
| 2026-12-24 | `loop-no-count`, by a recorder of the checks that never ran | 430 files | 2 | 0 |

A gap is a place where a break of the product function passed each related test. Batch 1 covered the writes, ids, ratings, usage figures, and refusal messages. Its gaps were the key of a rating strip, the codes of the import reasons, and the check of an answer against another section. The other six were refusal messages of a quote request. Each one now has a literal expected value, and each break now fails a test.

The other 33 places were safe, and 26 of them have a break of the source as proof. The places of this list that nobody read are mostly in the evaluation tools and the prompt tests, where this pattern is normal. So the next list is `computed-table`.

The second row is not a review of places. Two guards now run in each unit test (`docs/testing-patterns.md`, "Tests that check nothing"). No table was empty by mistake. 18 tests ran no assertion, and each one now has one. None of the 18 was a gap. Ten had a lookup that fails when the text is absent. Eight had a loop or a condition that finds nothing when the product is correct. The old form of four of these eight ran against a break of the product, and each one failed. The guard stays, because a new test with no assertion is more often an error.

The third row is a recorder (`tools/test-review/idle.config.mjs`). It ran the 430 files in which a check can be skipped, with 24,377 checks and 1,188 loops. Only 30 checks never ran. 19 of the 21 loops with no item look at browser storage, and each one failed when the product wrote a key that is not permitted. Two cases had no test at all, and each one now has a test: a lookup row that is over the size limit alone, and one shared word more than the overlap of two recordings.

These two results close `computed-table` and `loop-no-count`.

## What to do next

1. **Make the tests faster**. Part of this is complete (2026-12-24). See [Faster UI tests](../../testing-patterns.md#faster-ui-tests). What remains is to profile the 20 slowest UI files again.
2. **Read the lists that can hide an error**. This is complete (2026-12-24). See "Results so far".
3. **Break the source for each priority rule that has no such proof yet**. Start with tokens, browser storage, and the rule that the Worker never calls SchemeServe. The review has the table of rules.
4. **Take a small random sample of the files that nobody read**. Read 5 files of each large folder in full, and break the source once for each file. The result shows if the lists miss a kind of fault.
5. **Tidy the tests of low value**. Merge `prompt-sentence` and `constant-copy` into tables. This has the lowest priority, because it saves almost no time.

## How to keep the cost low

- Use a new agent for each batch of about 40 places, and give it only that list. Do not use one agent for the whole suite.
- Use a smaller model to sort the candidates. Use Fable 5.2 only for the doubtful ones and for step 3.
- Stop a list when a batch of 40 finds fewer than 2 real faults. Record that result.
- Run one test file at a time with one worker. Update the ledger after each batch.

## The tools

Run these from the root of the repo. `pnpm install` must be complete in `ss-assist-app/`.

```bash
(cd ss-assist-app && git ls-files | grep -E '\.test\.(tsx?|mjs)$') | node tools/test-review/analyze.mjs ss-assist-app /tmp/analysis.json
python3 tools/test-review/targets.py /tmp/analysis.json                     # the count for each list
python3 tools/test-review/targets.py /tmp/analysis.json computed-expected   # each place in one list
python3 tools/test-review/digest.py /tmp/analysis.json src/ui/chat          # titles and matchers of one folder
# the checks that never ran, from ss-assist-app/, in the queue
git ls-files | node ../tools/test-review/idle-files.mjs > /tmp/idle-files.txt
IDLE_OUT=/tmp/idle.jsonl npx vitest run --config ../tools/test-review/idle.config.mjs --root . $(cat /tmp/idle-files.txt)
python3 ../tools/test-review/idle.py /tmp/idle.jsonl
python3 tools/test-review/mut.py <source> <old> <new> <test files>          # break the source once, run the tests, restore it
```

## Open questions

- Who decides on a test that a batch marks for removal: Nic for each one, or Nic for each list?
