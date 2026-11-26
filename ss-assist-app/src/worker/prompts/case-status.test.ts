import { describe, expect, it } from "vitest";
import { TARGET_STATUSES, statusPickerLabel } from "../../domain/case/statuses";
import { CLEF, decisionInputs } from "../decision";
import { CASE_STATUS_ANSWER_IDS, CASE_STATUS_INSTRUCTIONS, caseStatusDecision, statusOfAnswerId } from "./case-status";

// Clef's id pattern for a question id. The task gives the answer ids the same pattern (decision.ts, sources).
const CLEF_ID = /^[A-Za-z0-9_.-]{1,100}$/;

describe("the Clef answer ids of the 10 target statuses", () => {
  it("maps each label of TARGET_STATUSES to one fixed id", () => {
    expect(CASE_STATUS_ANSWER_IDS).toEqual({
      Quotation: "Quotation",
      Cancelled: "Cancelled",
      Declined: "Declined",
      Draft: "Draft",
      Lapsed: "Lapsed",
      "More Info": "More_Info",
      NTU: "NTU",
      "On Cover": "On_Cover",
      Pending: "Pending",
      "User Saved": "User_Saved",
    });
    expect(Object.keys(CASE_STATUS_ANSWER_IDS)).toEqual([...TARGET_STATUSES]);
  });

  it("gives ids that pass Clef's id pattern and do not repeat", () => {
    const ids = Object.values(CASE_STATUS_ANSWER_IDS);
    for (const id of ids) expect(id).toMatch(CLEF_ID);
    expect(new Set(ids).size).toBe(TARGET_STATUSES.length);
  });

  it("maps each id back to its label, and gives undefined for any other text", () => {
    for (const label of TARGET_STATUSES) expect(statusOfAnswerId(CASE_STATUS_ANSWER_IDS[label])).toBe(label);
    for (const other of ["On Cover", "Pending (Invited)", "Invited", "Imminent", "__proto__", "toString", ""]) expect(statusOfAnswerId(other)).toBeUndefined();
  });

  it("never uses the picker text as an id", () => {
    expect(Object.values(CASE_STATUS_ANSWER_IDS)).not.toContain(statusPickerLabel("Pending"));
  });
});

describe("caseStatusDecision", () => {
  it("asks Clef one choice question with the request text as the state and the 10 ids as the answers", () => {
    const decision = caseStatusDecision("Put case 913377 on cover");
    expect(decision.model).toBe(CLEF);
    expect(decision.state).toBe("Put case 913377 on cover");
    expect(decision.instructions).toBe(CASE_STATUS_INSTRUCTIONS);
    expect(Object.keys(decision.answers)).toEqual(Object.values(CASE_STATUS_ANSWER_IDS));
  });

  it("describes each answer with its label, and says that Invited is Pending", () => {
    const { answers } = caseStatusDecision("x");
    for (const label of TARGET_STATUSES) expect(answers[CASE_STATUS_ANSWER_IDS[label]], label).toContain(`"${label}"`);
    expect(answers.Pending).toMatch(/Invited/);
  });

  it("builds inputs that decisionInputs accepts", () => {
    expect(decisionInputs(caseStatusDecision("set it back to user saved"))).toHaveProperty("inputs");
  });
});
