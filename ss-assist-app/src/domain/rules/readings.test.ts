import { describe, expect, it } from "vitest";
import {
  ALL_CONDITIONS,
  ANY_INSURER,
  BARE_QUESTION_REFERENCE,
  ANY_RECORD_TYPE,
  EXACT_CASE_SELECTORS,
  FORMULA_ARITHMETIC,
  FORMULA_DATES,
  FORMULA_EMPTY_ANSWER,
  FORMULA_LOGIC,
  FORMULA_POLICY_DATE,
  FORMULA_RECORD_FIELDS,
  FORMULA_RESULT,
  FORMULA_ROW_COLUMN,
  FORMULA_TEXT_AS_NUMBER,
  FORMULA_TEXT_ORDER,
  FORMULA_TWO_READINGS,
  NO_DELETED_MARKER,
  NULL_RECORD_TYPE,
  NULL_STATUS,
  DOCUMENT_NAME_PARAMETER,
  CONDITION_EMPTY_ANSWER,
  EMPTY_TEST_VALUE,
  INSURER_ADD,
  INSURER_RUN_OFF,
  RULE_MATCH,
  RULE_PAIR,
  RULE_ONLY_STATUS_GROUPS,
  ON_SAVE_QUESTIONS_TESTED,
  REFERRAL_NOT_TESTED,
  COMPARE_READS_ON_RULES,
  OVERLAPPING_SCOPES,
  PRIORITY_IN_GROUP,
  READINGS,
  RULE_CHECKS_READ_ON_RULES,
  SCOPE_GROUPS,
  TIES,
} from "./readings";

describe("READINGS", () => {
  it("starts with the reading that Core's list gives no marker for a deleted condition", () => {
    expect(READINGS[0]).toBe(NO_DELETED_MARKER);
    expect(NO_DELETED_MARKER.reading).toMatch(/^Core's list gives no marker for a deleted condition/);
  });

  it("gives each reading a unique id, a basis, and a source", () => {
    const ids = READINGS.map((reading) => reading.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const reading of READINGS) {
      expect(["source", "assumption"]).toContain(reading.basis);
      expect(reading.source.length).toBeGreaterThan(0);
    }
  });

  it("lists the run order readings with their sources", () => {
    for (const reading of [
      SCOPE_GROUPS,
      PRIORITY_IN_GROUP,
      ANY_INSURER,
      ANY_RECORD_TYPE,
      EXACT_CASE_SELECTORS,
      NULL_RECORD_TYPE,
      NULL_STATUS,
      TIES,
    ]) {
      expect(READINGS).toContain(reading);
    }
    expect(SCOPE_GROUPS.basis).toBe("source");
    expect(SCOPE_GROUPS.source).toMatch(/rules-and-referrals\.md/);
    expect(PRIORITY_IN_GROUP.source).toMatch(/RulesDb\.cs:187/);
    expect(ANY_INSURER.source).toMatch(/Query A/);
    expect(ANY_RECORD_TYPE.source).toMatch(/Query A/);
    expect(TIES.basis).toBe("assumption");
    expect(NULL_RECORD_TYPE.basis).toBe("assumption");
    expect(EXACT_CASE_SELECTORS.basis).toBe("assumption");
    expect(NULL_STATUS.basis).toBe("assumption");
    expect(SCOPE_GROUPS.source).toMatch(/slice-3-rules-view\.md/);
    expect(ANY_RECORD_TYPE.reading).not.toMatch(/exact case/);
    expect(TIES.reading).toMatch(/by rule id/);
    expect(TIES.reading).toMatch(/show no tie mark/);
    expect(TIES.reading).toMatch(/only the rules that run/);
    expect(TIES.source).toMatch(/Editing Rules/);
    expect(TIES.source).toMatch(/2026-11-26/);
  });

  it("marks the reading that a rule fires when all its conditions are true, from the package of the rule engine", () => {
    expect(READINGS).toContain(ALL_CONDITIONS);
    expect(ALL_CONDITIONS.basis).toBe("source");
    expect(ALL_CONDITIONS.reading).toMatch(/every condition is true/);
    expect(ALL_CONDITIONS.source).toMatch(/RuleCondition\.cs/);
  });

  it("lists the reading that the rule checks read switched-on rules only, as an assumption", () => {
    expect(READINGS).toContain(RULE_CHECKS_READ_ON_RULES);
    expect(RULE_CHECKS_READ_ON_RULES.basis).toBe("assumption");
    expect(RULE_CHECKS_READ_ON_RULES.reading).toMatch(/^The rule checks read switched-on rules only\./);
  });

  it("lists the readings of the document check: overlapping scopes from a source, the document name as an assumption", () => {
    expect(READINGS).toContain(OVERLAPPING_SCOPES);
    expect(READINGS).toContain(DOCUMENT_NAME_PARAMETER);
    expect(OVERLAPPING_SCOPES.basis).toBe("source");
    expect(OVERLAPPING_SCOPES.reading).toMatch(/Any insurer overlaps every insurer, and All overlaps every record type\./);
    expect(OVERLAPPING_SCOPES.reading).toMatch(/A null record type overlaps only All and null \(reading NULL_RECORD_TYPE\)\./);
    expect(DOCUMENT_NAME_PARAMETER.basis).toBe("assumption");
    expect(DOCUMENT_NAME_PARAMETER.source).toMatch(/D1/);
  });

  it("lists the readings of the comparison and the insurer change", () => {
    for (const reading of [RULE_MATCH, COMPARE_READS_ON_RULES, INSURER_RUN_OFF, INSURER_ADD]) expect(READINGS).toContain(reading);
    expect(RULE_MATCH.basis).toBe("source");
    expect(RULE_MATCH.source).toMatch(/slice-3-rules-view\.md/);
    expect(RULE_MATCH.reading).toMatch(/Insurer and the ids are not part of the match/);
    expect(COMPARE_READS_ON_RULES.basis).toBe("assumption");
    expect(INSURER_RUN_OFF.basis).toBe("assumption");
    expect(INSURER_ADD.basis).toBe("assumption");
    expect(INSURER_ADD.reading).toMatch(/under the new insurer or under any insurer/);
  });

  it("lists the reading of the pairs that differ in a value as an assumption, after the match of equal rules", () => {
    expect(READINGS.indexOf(RULE_PAIR)).toBe(READINGS.indexOf(RULE_MATCH) + 1);
    expect(RULE_PAIR.basis).toBe("assumption");
    expect(RULE_PAIR.reading).toMatch(/most conditions in common, then the first in run order/);
  });

  it("lists the formula readings as assumptions", () => {
    expect(READINGS).toContain(FORMULA_RESULT);
    expect(READINGS).toContain(BARE_QUESTION_REFERENCE);
    expect(FORMULA_RESULT.basis).toBe("assumption");
    expect(FORMULA_RESULT.reading).toMatch(/compares that value with the test value/);
    expect(FORMULA_RESULT.source).toMatch(/D1/);
    expect(BARE_QUESTION_REFERENCE.basis).toBe("assumption");
    expect(BARE_QUESTION_REFERENCE.reading).toMatch(/answer to that question/);
  });

  it("records Nic's decision that an empty test value compares as text, and names the alternative", () => {
    expect(READINGS).toContain(EMPTY_TEST_VALUE);
    expect(EMPTY_TEST_VALUE.basis).toBe("assumption");
    expect(EMPTY_TEST_VALUE.source).toMatch(/Nic decided .* on 2026-11-26/);
    expect(EMPTY_TEST_VALUE.reading).toMatch(/compares as text/);
    expect(EMPTY_TEST_VALUE.reading).toMatch(/reads an empty text as 0/);
    expect(EMPTY_TEST_VALUE.reading).toMatch(/test value only/);
  });

  it("records Nic's decision that an empty answer compares as the rule engine compares it", () => {
    expect(READINGS).toContain(CONDITION_EMPTY_ANSWER);
    expect(CONDITION_EMPTY_ANSWER.basis).toBe("source");
    expect(CONDITION_EMPTY_ANSWER.source).toMatch(/Nic decided .* on 2026-12-31/);
    expect(CONDITION_EMPTY_ANSWER.source).toMatch(/RuleCondition\.EvaluateString/);
    expect(CONDITION_EMPTY_ANSWER.reading).toMatch(/less than each number and each date/);
    expect(EMPTY_TEST_VALUE.reading).toMatch(/CONDITION_EMPTY_ANSWER/);
  });

  it("lists the readings of the formula evaluator", () => {
    const evaluator = [
      FORMULA_TWO_READINGS,
      FORMULA_TEXT_AS_NUMBER,
      FORMULA_TEXT_ORDER,
      FORMULA_DATES,
      FORMULA_ARITHMETIC,
      FORMULA_LOGIC,
      FORMULA_EMPTY_ANSWER,
      FORMULA_ROW_COLUMN,
      FORMULA_POLICY_DATE,
    ];
    for (const reading of evaluator) expect(READINGS).toContain(reading);
    expect(FORMULA_TWO_READINGS.source).toMatch(/slice-3-rules-view\.md/);
    expect(FORMULA_TWO_READINGS.source).toMatch(/Nic decided .* on 2026-11-26/);
    expect(FORMULA_TWO_READINGS.reading).toMatch(/question 23/);
    expect(FORMULA_TWO_READINGS.reading).toMatch(/question 41/);
    expect(FORMULA_TWO_READINGS.reading).toMatch(/compare as numbers only/);
    expect(FORMULA_TWO_READINGS.reading).toMatch(/EMPTY_TEST_VALUE/);
    for (const reading of evaluator) expect(reading.basis).toBe("assumption");
    expect(FORMULA_TEXT_AS_NUMBER.reading).toMatch(/thousands separator/);
    expect(FORMULA_DATES.reading).toMatch(/year-month-day/);
    expect(FORMULA_DATES.reading).toMatch(/UTC/);
    expect(FORMULA_DATES.reading).toMatch(/\[Now\] is the time of the test/);
    expect(FORMULA_ARITHMETIC.reading).toMatch(/division by zero/i);
    expect(FORMULA_LOGIC.reading).toMatch(/IF/);
    expect(FORMULA_ROW_COLUMN.reading).toMatch(/Cover, Result, or Rate/);
    expect(FORMULA_POLICY_DATE.reading).toMatch(/Policy\.InceptionDate/);
    expect(FORMULA_POLICY_DATE.reading).toMatch(/record inception date/);
    expect(FORMULA_POLICY_DATE.reading).toMatch(/adjustment or a renewal/);
    expect(FORMULA_POLICY_DATE.reading).toMatch(/open for Nic/);
    expect(FORMULA_ARITHMETIC.reading).toMatch(/join two texts/);
    expect(FORMULA_ARITHMETIC.reading).toMatch(/question 41/);
  });
});

describe("the readings of the rule-only statuses", () => {
  it("records that a rule at Referral or On Save Questions has its own status group, from Core's rule store", () => {
    expect(READINGS).toContain(RULE_ONLY_STATUS_GROUPS);
    expect(RULE_ONLY_STATUS_GROUPS.basis).toBe("source");
    expect(RULE_ONLY_STATUS_GROUPS.reading).toMatch(/Referral/);
    expect(RULE_ONLY_STATUS_GROUPS.reading).toMatch(/On Save Questions/);
    expect(RULE_ONLY_STATUS_GROUPS.reading).toMatch(/own status group/);
    expect(RULE_ONLY_STATUS_GROUPS.source).toMatch(/RulesApi\/BLL\/RuleTranslationService\.cs:36/);
    expect(RULE_ONLY_STATUS_GROUPS.source).toMatch(/rulesAPI_data\.ts/);
    expect(RULE_ONLY_STATUS_GROUPS.source).toMatch(/949cdaf/);
  });

  it("records that the rule test offers On Save Questions, from Nic's statement of 2026-11-27", () => {
    expect(READINGS).toContain(ON_SAVE_QUESTIONS_TESTED);
    expect(ON_SAVE_QUESTIONS_TESTED.basis).toBe("assumption");
    expect(ON_SAVE_QUESTIONS_TESTED.reading).toMatch(/offers On Save Questions/);
    expect(ON_SAVE_QUESTIONS_TESTED.reading).toMatch(/The platform runs these rules when a status change is written\./);
    expect(ON_SAVE_QUESTIONS_TESTED.reading).toMatch(/\[Record\.Status\] reads the status of the case record/);
    expect(ON_SAVE_QUESTIONS_TESTED.source).toMatch(/Nic stated on 2026-11-27/);
    expect(ON_SAVE_QUESTIONS_TESTED.source).toMatch(/Core's source has no On Save Questions status/);
    expect(ON_SAVE_QUESTIONS_TESTED.reading).toMatch(
      /The platform probably reads the status that the change writes, but the rule test has no target status, so it reads the current status\./,
    );
    expect(ON_SAVE_QUESTIONS_TESTED.source).toMatch(/CasesApi\/Models\/CaseRecordsSearch\.cs:20-43/);
    expect(ON_SAVE_QUESTIONS_TESTED.source).toMatch(/QuoteApi\/BLL\/CaseRecordCreationService\.cs:2458-2471/);
    expect(ON_SAVE_QUESTIONS_TESTED.source).toMatch(/admSchemeServeDBLib/);
  });

  it("records in the reading of record fields that [Record.Status] at On Save Questions is the status of the case record", () => {
    expect(FORMULA_RECORD_FIELDS.reading).toMatch(
      /\[Record\.Status\] is the status of the test, from the test inputs, except at On Save Questions, where it is the status of the case record \(reading on-save-questions-tested\)\./,
    );
  });

  it("records that the rule test does not offer Referral, from Nic's statement and the case statuses of Core", () => {
    expect(READINGS).toContain(REFERRAL_NOT_TESTED);
    expect(REFERRAL_NOT_TESTED.basis).toBe("assumption");
    expect(REFERRAL_NOT_TESTED.reading).toMatch(/does not offer Referral/);
    expect(REFERRAL_NOT_TESTED.reading).toMatch(/Referral is a status that the rules apply\. A change to it does not run the rules\./);
    expect(REFERRAL_NOT_TESTED.source).toMatch(/Nic stated on 2026-11-27/);
    expect(REFERRAL_NOT_TESTED.source).toMatch(/CasesApi\/Models\/CaseRecordsSearch\.cs/);
    expect(REFERRAL_NOT_TESTED.source).toMatch(/QuoteApi\/BLL\/CaseRecordCreationService\.cs:2458-2471/);
    // Core's documents API has Referral as the status at which a document was made.
    expect(REFERRAL_NOT_TESTED.source).toMatch(/DocumentsApi\/Models\/Document\.cs:15-28/);
    expect(REFERRAL_NOT_TESTED.source).toMatch(/GeneratedAtStatus/);
    expect(REFERRAL_NOT_TESTED.source).not.toMatch(/no text Referral/);
  });

  it("writes the full Core project names in the sources of the three readings", () => {
    for (const reading of [RULE_ONLY_STATUS_GROUPS, ON_SAVE_QUESTIONS_TESTED, REFERRAL_NOT_TESTED]) {
      expect(reading.source).not.toMatch(/\b(RA|QA|CA)\//);
    }
  });
});
