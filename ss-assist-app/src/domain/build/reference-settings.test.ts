import { describe, expect, it } from "vitest";
import { SCHEME_FIELDS, SCHEME_SETTING_KEYS } from "../bundle/scheme-record";
import { effectOf, referenceSettings, type SettingEffect } from "./reference-settings";

// The class of each copied field and setting of the reference scheme (slice 11 Task 15, review O4).

const NAMES = [...SCHEME_FIELDS.map(([name]) => name), ...SCHEME_SETTING_KEYS];

describe("effectOf", () => {
  it.each<[string, SettingEffect]>([
    ["emailOnCreation", "email"],
    ["SendEmailsWhenBuyingSavedQuotes", "email"],
    ["onlinePayment", "payment"],
    ["DirectDebitPayment", "payment"],
    ["isSharedScheme", "share"],
    ["IsForPublishOnCommunityWebsites", "share"],
    ["autoOnCover", "automatic"],
    ["autoRenew", "automatic"],
    ["AutomaticallyInviteAgents", "automatic"],
    ["defaultCommissionPercentage", "price"],
    ["defaultPolicyFee", "price"],
    ["taxName", "price"],
    ["AllowZeroPremium", "price"],
    ["DoNotProRataMTA", "price"],
    ["LockAllRatesAtRenewal", "price"],
    ["AllowBrokerToStartCover", "access"],
    ["OnCoverUserMode", "access"],
    ["RestrictBackdating", "access"],
    ["renewable", "access"],
    ["RenewableByAgents", "access"],
    ["RenewableByAgentsAndClients", "access"],
    ["RenewableByClients", "access"],
    ["AdjustableByAgentsAndClients", "access"],
    ["DaysQuoteValid", "other"],
  ])("gives %s the class %s", (name, effect) => {
    expect(effectOf(name)).toBe(effect);
  });

  it("gives a key that Core does not define, and a key with no clear meaning, the class unknown", () => {
    expect(effectOf("SynthNewKey")).toBe("unknown");
    expect(effectOf("constructor")).toBe("unknown");
    expect(NAMES.filter((name) => effectOf(name) === "unknown").sort()).toEqual(["CustomSchemeVisibility", "DevelopmentMode", "EnableAggregation", "IsUserPermissionRequired", "PerilLookup", "QuoteMetaDescription", "RateMainBeforeAddOns", "RatingVersion", "ShowPostQuoteOnReferred"]);
  });
});

describe("referenceSettings", () => {
  it("shows a shared reference scheme as not shared, because the import creates each scheme so", () => {
    expect(referenceSettings({ primaryCategory: { sourceId: 4, name: "" }, insurers: [], fields: [{ name: "isSharedScheme", value: true }] }).open).toEqual([{ effect: "share", items: [{ name: "isSharedScheme", value: "false" }] }]);
  });

  it("puts each field and setting with an effect in the open list with its value, and the rest in the other list", () => {
    const { open, other } = referenceSettings({
      primaryCategory: { sourceId: 4, name: "" },
      insurers: [],
      fields: [{ name: "autoOnCover", value: true }, { name: "defaultPolicyFee", value: 25 }, { name: "lcid", value: 2057 }, { name: "description", value: "" }],
      settings: [{ key: "AutomaticallyInviteAgents", value: "False" }, { key: "SynthNewKey", value: null }, { key: "DaysQuoteValid", value: "30" }],
    });
    expect(open).toEqual([
      { effect: "automatic", items: [{ name: "autoOnCover", value: "true" }, { name: "AutomaticallyInviteAgents", value: "False" }] },
      { effect: "price", items: [{ name: "defaultPolicyFee", value: "25" }] },
      { effect: "unknown", items: [{ name: "SynthNewKey", value: "" }] },
    ]);
    expect(other).toEqual([{ name: "lcid", value: "2057" }, { name: "DaysQuoteValid", value: "30" }]);
  });
});
