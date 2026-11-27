import { describe, expect, it } from "vitest";
import { onSaveQuestionsNote, referralNote } from "./RuleTest";

// The notes under the status to test when a rule uses a rule-only status. Nic stated the reasons on 2026-11-27
// (readings REFERRAL_NOT_TESTED and ON_SAVE_QUESTIONS_TESTED). Each stored value shows in quotes, so that a stored
// space is visible.
const REFERRAL = "Referral is a status that the rules apply. A change to it does not run the rules.";
const ON_SAVE = "The platform runs these rules when a status change is written. At this status, [Record.Status] reads the status of the case record.";

describe("referralNote", () => {
  it("quotes one value", () => {
    expect(referralNote(["Referral"])).toBe(`Not offered: "Referral". ${REFERRAL}`);
  });

  it("keeps a trailing space visible inside the quotes", () => {
    expect(referralNote(["referral "])).toBe(`Not offered: "referral ". ${REFERRAL}`);
  });

  it("joins two values with and", () => {
    expect(referralNote(["Referral", "referral"])).toBe(`Not offered: "Referral" and "referral". ${REFERRAL}`);
  });

  it("joins three values with commas and a final and", () => {
    expect(referralNote(["Referral", "referral", "REFERRAL"])).toBe(`Not offered: "Referral", "referral" and "REFERRAL". ${REFERRAL}`);
  });
});

describe("onSaveQuestionsNote", () => {
  it("quotes one value", () => {
    expect(onSaveQuestionsNote(["On Save Questions"])).toBe(`Offered: "On Save Questions". ${ON_SAVE}`);
  });

  it("joins two values with and, and keeps a trailing space visible", () => {
    expect(onSaveQuestionsNote(["On Save Questions", "on save questions "])).toBe(
      `Offered: "On Save Questions" and "on save questions ". ${ON_SAVE}`,
    );
  });
});
