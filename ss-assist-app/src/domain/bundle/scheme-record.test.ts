import { describe, expect, it } from "vitest";
import { isSchemeField, isSchemeSetting, SCHEME_FIELDS, SCHEME_LEFT_OUT_TEXT, SCHEME_SETTING_KEYS, schemeRecord } from "./scheme-record";
import type { BundleInsurer } from "./types";

// The scheme record of a bundle: the base fields and the settings of the scheme, as GET /schemes/{id} gives them,
// less each field and setting that the create does not take or that names a person or an account.
// Plan: docs/specs/doing/slice-7-scheme-export-import-plan.md, Task 10a. Synthetic data only.

const INSURERS: BundleInsurer[] = [
  { sourceId: 5, name: "Synth Insurer", prefix: "SYN", policyRefPrefix: "SYNP", fullname: "Synth Insurer Limited", regulator: null, tradeDeclaration: null },
];

// A read of GET /schemes/{id} in the shape of Scheme (SchemesApi/Models/Schemes/Scheme.cs:136-174). Each id has its
// own value, so that a test can find a leaked id in the JSON text.
function read(fields: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    schemeId: 70101,
    accountId: 70202,
    masterAccountId: 70303,
    sharedToMasterAccountId: 70404,
    currencyCode: "GBP",
    salesTypeComputed: 70505,
    createdByIP: "192.0.2.1",
    createdById: 70606,
    createdDate: "2026-01-02T03:04:05",
    modifiedLastByIP: "192.0.2.2",
    modifiedLastById: 70707,
    modifiedLastDate: "2026-01-03T03:04:05",
    name: "Synth Shop",
    description: "Synthetic shop cover",
    schemeRef: "SYN-SHOP",
    colourRef: "",
    taxName: "IPT",
    lcid: 2057,
    policyLengthInMonths: 12,
    defaultCommissionPercentage: 17.5,
    allowMonthly: true,
    renewable: true,
    isPremiumFinance: false,
    isSharedScheme: false,
    primaryCategoryId: 4,
    secondaryCategoryId: 9,
    insurers: [5],
    schemeSettings: [
      { key: "DaysQuoteValid", value: "30" },
      { key: "AllowZeroPremium", value: "True" },
      { key: "AddressLookup", value: "NO" },
      { key: "RatingVersion", value: null },
    ],
    ...fields,
  };
}

function names(fields: readonly { name: string }[] | undefined): string[] {
  return (fields ?? []).map(({ name }) => name);
}

describe("schemeRecord", () => {
  it("keeps the primary category and the insurers as before", () => {
    const scheme = schemeRecord(read(), INSURERS);
    expect(scheme.primaryCategory).toEqual({ sourceId: 4, name: "" });
    expect(scheme.insurers).toEqual(INSURERS);
  });

  it("keeps each base field that the create takes, as {name, value} in the order of SchemeBase, and no field that Core sets", () => {
    const scheme = schemeRecord(read(), INSURERS);
    expect(scheme.fields).toEqual([
      { name: "allowMonthly", value: true },
      { name: "colourRef", value: "" },
      { name: "defaultCommissionPercentage", value: 17.5 },
      { name: "description", value: "Synthetic shop cover" },
      { name: "isPremiumFinance", value: false },
      { name: "isSharedScheme", value: false },
      { name: "lcid", value: 2057 },
      { name: "policyLengthInMonths", value: 12 },
      { name: "renewable", value: true },
      { name: "schemeRef", value: "SYN-SHOP" },
      { name: "taxName", value: "IPT" },
    ]);
    expect(scheme.leftOut).toEqual([]);
  });

  it("keeps the name out of the fields, because the source holds it and the import names the new scheme", () => {
    expect(names(schemeRecord(read(), INSURERS).fields)).not.toContain("name");
  });

  it("keeps the secondary category source id in its own field, apart from the fields", () => {
    const scheme = schemeRecord(read(), INSURERS);
    expect(scheme.secondaryCategory).toEqual({ sourceId: 9, name: "" });
    expect(names(scheme.fields)).not.toContain("secondaryCategoryId");
    expect(schemeRecord(read({ secondaryCategoryId: undefined }), INSURERS).secondaryCategory).toBeUndefined();
  });

  it("holds no source id, account id, user id, or audit value of the read", () => {
    const text = JSON.stringify(schemeRecord(read({ schemeSetLiveById: 70808 }), INSURERS));
    for (const value of ["70101", "70202", "70303", "70404", "70505", "70606", "70707", "70808", "192.0.2", "2026-01-0", "GBP"]) {
      expect(text, value).not.toContain(value);
    }
  });

  it("leaves out the user who set the scheme live, and keeps the date and the shared mark (Nic, 2026-11-30)", () => {
    const scheme = schemeRecord(read({ schemeSetLiveById: 70808, schemeSetLiveDate: "2026-02-02T00:00:00", isSharedScheme: true }), INSURERS);
    expect(names(scheme.fields)).not.toContain("schemeSetLiveById");
    expect(scheme.fields).toContainEqual({ name: "schemeSetLiveDate", value: "2026-02-02T00:00:00" });
    expect(scheme.fields).toContainEqual({ name: "isSharedScheme", value: true });
    expect(scheme.leftOut).toEqual([{ item: "field", name: "schemeSetLiveById", code: "scheme:user-id", reason: SCHEME_LEFT_OUT_TEXT["scheme:user-id"] }]);
  });

  it("lists no left-out field when the read holds no value for it", () => {
    const scheme = schemeRecord(read({ isSharedScheme: false, schemeSetLiveById: null }), INSURERS);
    expect(scheme.leftOut).toEqual([]);
  });

  it("leaves out a field whose value the create does not take, with the reason", () => {
    const scheme = schemeRecord(read({ lcid: "2057", allowMonthly: "yes", taxName: null, secondaryCategoryId: 0 }), INSURERS);
    expect(names(scheme.fields)).not.toContain("lcid");
    expect(names(scheme.fields)).not.toContain("allowMonthly");
    expect(names(scheme.fields)).not.toContain("taxName");
    expect(scheme.secondaryCategory).toBeUndefined();
    expect(scheme.leftOut?.map(({ name, code }) => [name, code])).toEqual([
      ["allowMonthly", "scheme:unreadable-value"],
      ["lcid", "scheme:unreadable-value"],
      ["secondaryCategoryId", "scheme:unreadable-value"],
    ]);
  });

  it("leaves out a text field that holds an email address", () => {
    const scheme = schemeRecord(read({ description: "Ask synth.person@example.test" }), INSURERS);
    expect(names(scheme.fields)).not.toContain("description");
    expect(scheme.leftOut).toEqual([{ item: "field", name: "description", code: "scheme:email-value", reason: SCHEME_LEFT_OUT_TEXT["scheme:email-value"] }]);
  });

  it("keeps each setting of a key that Core defines, in the order of the read, as {key, value}", () => {
    expect(schemeRecord(read(), INSURERS).settings).toEqual([
      { key: "DaysQuoteValid", value: "30" },
      { key: "AllowZeroPremium", value: "True" },
      { key: "AddressLookup", value: "NO" },
      { key: "RatingVersion", value: null },
    ]);
  });

  it("leaves out the email setting, the template setting, FinanceProvider, an email value, and a second value of one key, and keeps a plain unknown key", () => {
    const scheme = schemeRecord(
      read({
        schemeSettings: [
          { key: "DaysQuoteValid", value: "30" },
          { key: "DefaultStatusChangeAllEmailTo", value: "team@example.test" },
          { key: "DocumentTemplateForDD", value: "8401" },
          { key: "SynthLegacyKey", value: "1" },
          { key: "QuoteMetaDescription", value: "Call synth.person@example.test" },
          { key: "AllowZeroPremium", value: 1 },
          { value: "x" },
          { key: "FinanceProvider", value: "Synth Finance" },
          { key: "DaysQuoteValid", value: "60" },
        ],
      }),
      INSURERS,
    );
    // Nic, 2026-11-30: a key that SchemesApi does not define is kept and listed in summary.md.
    expect(scheme.settings).toEqual([
      { key: "DaysQuoteValid", value: "30" },
      { key: "SynthLegacyKey", value: "1" },
    ]);
    expect(scheme.leftOut?.map(({ item, name, code }) => [item, name, code])).toEqual([
      ["setting", "DefaultStatusChangeAllEmailTo", "scheme:email-setting"],
      ["setting", "DocumentTemplateForDD", "scheme:template-setting"],
      ["setting", "QuoteMetaDescription", "scheme:email-value"],
      ["setting", "AllowZeroPremium", "scheme:unreadable-value"],
      ["setting", "", "scheme:unreadable-value"],
      ["setting", "FinanceProvider", "scheme:unknown-meaning"],
      ["setting", "DaysQuoteValid", "scheme:duplicate-setting"],
    ]);
    expect(JSON.stringify(scheme)).not.toContain("example.test");
    expect(JSON.stringify(scheme)).not.toContain("8401");
  });

  it("takes the fields of SchemeBase that the create takes, less the name and the left-out fields", () => {
    const kept = SCHEME_FIELDS.map(([name]) => name);
    expect(kept).toHaveLength(25);
    for (const name of ["name", "schemeSetLiveById", "secondaryCategoryId", "primaryCategoryId", "schemeId", "accountId"]) {
      expect(kept, name).not.toContain(name);
    }
  });

  it("gives one predicate for a setting that the bundle may hold", () => {
    expect(isSchemeSetting({ key: "DaysQuoteValid", value: "30" })).toBe(true);
    expect(isSchemeSetting({ key: "RatingVersion", value: null })).toBe(true);
    // Nic, 2026-11-30: a plain key that SchemesApi does not define is kept.
    expect(isSchemeSetting({ key: "SynthLegacyKey", value: "1" })).toBe(true);
    for (const setting of [
      { key: "Synth key; drop", value: "1" },
      { key: "DefaultStatusChangeAllEmailTo", value: "x" },
      { key: "DocumentTemplateForDD", value: "1" },
      { key: "FinanceProvider", value: "x" },
      { key: "QuoteMetaDescription", value: "a synth.person@example.test" },
      { key: "DaysQuoteValid", value: 30 },
    ]) {
      expect(isSchemeSetting(setting), setting.key).toBe(false);
    }
  });

  it("gives one predicate for a field that the bundle may hold", () => {
    expect(isSchemeField("description", "Synthetic shop cover")).toBe(true);
    expect(isSchemeField("description", "Ask synth.person@example.test")).toBe(false);
    expect(isSchemeField("schemeSetLiveById", 70808)).toBe(false);
    expect(isSchemeField("lcid", "2057")).toBe(false);
  });

  it("gives an empty settings list when the read has none", () => {
    expect(schemeRecord(read({ schemeSettings: undefined }), INSURERS).settings).toEqual([]);
  });

  it("knows each setting key of Core's SchemeSettingKeys", () => {
    expect(SCHEME_SETTING_KEYS.size).toBe(108);
    expect(SCHEME_SETTING_KEYS.has("ActivateExternalPayments")).toBe(true);
    expect(SCHEME_SETTING_KEYS.has("UsePaymentDetailsFromMasterNotSharer")).toBe(true);
  });
});
