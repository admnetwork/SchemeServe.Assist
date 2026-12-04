import { describe, expect, it } from "vitest";
import { MANIFEST, SCHEME_10A } from "../../../test/import-plan";
import { leaveOutSettings, leftOutSettingNote, SETTINGS_ACCESS_TEXT, settingsChoiceNeeded, WITHOUT_SETTINGS_CODE } from "./settings-access";
import type { Manifest } from "./types";

// Slice 10 Task 3: the role check at load. A new-scheme import of a bundle with scheme settings needs AdmSuperUsers.
// The claim decides the message only. Synthetic data only.

const WITH_SETTINGS: Manifest = { ...MANIFEST, scheme: SCHEME_10A };

describe("settingsChoiceNeeded", () => {
  it("gives the count of settings for a session outside AdmSuperUsers and a new-scheme bundle with settings", () => {
    expect(settingsChoiceNeeded({ manifest: WITH_SETTINGS, settingsReadable: false })).toBe(3);
  });

  it("gives 0 for an AdmSuperUsers session", () => {
    expect(settingsChoiceNeeded({ manifest: WITH_SETTINGS, settingsReadable: true })).toBe(0);
  });

  it("gives 0 for a bundle with no settings, and for an older bundle with no scheme record", () => {
    expect(settingsChoiceNeeded({ manifest: { ...MANIFEST, scheme: { ...SCHEME_10A, settings: [] } }, settingsReadable: false })).toBe(0);
    expect(settingsChoiceNeeded({ manifest: MANIFEST, settingsReadable: false })).toBe(0);
  });

  it("gives 0 for an existing-scheme import and for a later batch, which run no scheme step", () => {
    expect(settingsChoiceNeeded({ manifest: WITH_SETTINGS, settingsReadable: false, existing: true })).toBe(0);
    expect(settingsChoiceNeeded({ manifest: WITH_SETTINGS, settingsReadable: false, later: true })).toBe(0);
  });

  it("counts only the settings that the scheme create can send: a setting the export may not hold, and a second key, do not count", () => {
    const settings = [...(SCHEME_10A.settings ?? []), { key: "FinanceProvider", value: "x" }, { key: "DaysQuoteValid", value: "60" }];
    expect(settingsChoiceNeeded({ manifest: { ...MANIFEST, scheme: { ...SCHEME_10A, settings } }, settingsReadable: false })).toBe(3);
  });
});

describe("leaveOutSettings", () => {
  it("lists each setting by key with the reason code and the fixed reason, never the value", () => {
    const items = leaveOutSettings(SCHEME_10A.settings ?? []);
    expect(items).toEqual([
      { key: "DaysQuoteValid", code: WITHOUT_SETTINGS_CODE, reason: SETTINGS_ACCESS_TEXT.leftOut },
      { key: "AddressLookup", code: WITHOUT_SETTINGS_CODE, reason: SETTINGS_ACCESS_TEXT.leftOut },
      { key: "RatingVersion", code: WITHOUT_SETTINGS_CODE, reason: SETTINGS_ACCESS_TEXT.leftOut },
    ]);
    const note = leftOutSettingNote(items[0]);
    expect(note).toContain("DaysQuoteValid");
    expect(note).toContain(WITHOUT_SETTINGS_CODE);
    expect(note).not.toContain("30");
  });

  // Review of Task 3: distinct values, so that a leak cannot hide behind text that is in the note for another reason.
  it("puts no setting value in the list or in any note", () => {
    const settings = [
      { key: "DaysQuoteValid", value: "73916" },
      { key: "AddressLookup", value: "QvxSentinelLookup" },
    ];
    const items = leaveOutSettings(settings);
    const text = [JSON.stringify(items), ...items.map(leftOutSettingNote)].join(" ");
    for (const { value } of settings) expect(text).not.toContain(value);
  });
});
