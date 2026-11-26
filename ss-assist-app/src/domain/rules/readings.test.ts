import { describe, expect, it } from "vitest";
import {
  ALL_CONDITIONS,
  ANY_INSURER,
  BARE_QUESTION_REFERENCE,
  ANY_RECORD_TYPE,
  EXACT_CASE_SELECTORS,
  FORMULA_RESULT,
  NO_DELETED_MARKER,
  NULL_RECORD_TYPE,
  NULL_STATUS,
  DOCUMENT_NAME_PARAMETER,
  INSURER_ADD,
  INSURER_RUN_OFF,
  RULE_MATCH,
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

  it("marks the reading that a rule fires when all its conditions are true as an assumption", () => {
    expect(READINGS).toContain(ALL_CONDITIONS);
    expect(ALL_CONDITIONS.basis).toBe("assumption");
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

  it("lists the formula readings as assumptions", () => {
    expect(READINGS).toContain(FORMULA_RESULT);
    expect(READINGS).toContain(BARE_QUESTION_REFERENCE);
    expect(FORMULA_RESULT.basis).toBe("assumption");
    expect(FORMULA_RESULT.reading).toMatch(/compares that value with the test value/);
    expect(FORMULA_RESULT.source).toMatch(/D1/);
    expect(BARE_QUESTION_REFERENCE.basis).toBe("assumption");
    expect(BARE_QUESTION_REFERENCE.reading).toMatch(/answer to that question/);
  });
});
