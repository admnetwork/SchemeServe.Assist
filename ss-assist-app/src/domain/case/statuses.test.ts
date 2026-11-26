import { describe, expect, it } from "vitest";
import statusesSource from "./statuses.ts?raw";
import {
  CASE_TYPES,
  isCaseType,
  isReadOnlyStatus,
  isTargetStatus,
  READ_ONLY_STATUSES,
  statusPickerLabel,
  TARGET_STATUSES,
} from "./statuses";

describe("case statuses", () => {
  it("holds the 10 target labels in Core's order (CaseRecordCreationService.cs:2460-2469)", () => {
    expect(TARGET_STATUSES).toEqual([
      "Quotation",
      "Cancelled",
      "Declined",
      "Draft",
      "Lapsed",
      "More Info",
      "NTU",
      "On Cover",
      "Pending",
      "User Saved",
    ]);
  });

  it("holds Error and Imminent as read-only statuses", () => {
    expect(READ_ONLY_STATUSES).toEqual(["Error", "Imminent"]);
    for (const status of READ_ONLY_STATUSES) expect(isTargetStatus(status)).toBe(false);
  });

  it("holds the 3 type labels", () => {
    expect(CASE_TYPES).toEqual(["First Premium", "Adjustment", "Renewal"]);
  });

  it("knows each label by its text with spaces, and not by the enum name", () => {
    for (const status of TARGET_STATUSES) expect(isTargetStatus(status)).toBe(true);
    expect(isTargetStatus("OnCover")).toBe(false);
    expect(isTargetStatus("on cover")).toBe(false);
    expect(isReadOnlyStatus("Error")).toBe(true);
    expect(isReadOnlyStatus("Quotation")).toBe(false);
    expect(isCaseType("First Premium")).toBe(true);
    expect(isCaseType("FirstPremium")).toBe(false);
  });

  it("shows Pending as Pending (Invited) in the picker, and each other label as it is", () => {
    expect(statusPickerLabel("Pending")).toBe("Pending (Invited)");
    for (const status of TARGET_STATUSES.filter((label) => label !== "Pending")) {
      expect(statusPickerLabel(status)).toBe(status);
    }
  });

  it("cites a Core file and line on the line of each label", () => {
    const lines = statusesSource.split("\n");
    for (const label of [...TARGET_STATUSES, ...READ_ONLY_STATUSES, ...CASE_TYPES]) {
      const line = lines.find((text) => text.trimStart().startsWith(`"${label}",`));
      expect(line, label).toBeDefined();
      expect(line, label).toMatch(/\/\/ .*\.cs:\d+/);
    }
  });
});
