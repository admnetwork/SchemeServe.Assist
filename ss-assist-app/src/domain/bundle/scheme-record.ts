import type { BundleInsurer, BundleScheme, NamedSourceId, SchemeField, SchemeLeftOut, SchemeLeftOutCode, SchemeSetting } from "./types";

// The scheme record of a bundle. Plan: docs/specs/doing/slice-7-scheme-export-import-plan.md, Task 10a.
// The export keeps the base fields and the settings of the scheme from GET /schemes/{id}, filtered to what
// POST /schemes/ takes. Source: ../SchemeServe.Core at e4dafc793.
// - Read: Scheme (SchemesApi/Models/Schemes/Scheme.cs:136-174) on SchemeInput (:96-110) on SchemeBase (:13-94). Core
//   adds the settings and the insurer ids to the read (BLL/SchemesService.cs:69-90). It also sends fields that Core
//   sets: schemeId, accountId, currencyCode, salesTypeComputed, masterAccountId, sharedToMasterAccountId, and the
//   created, modified, and deleted fields. The export keeps none of them.
// - Most fields of SchemeBase have DefaultValueHandling.Ignore, so the read leaves out a false flag, a 0 number, and a
//   null text. A field that the read leaves out is absent here too, and the create then takes its default.
// - Create: SchemeInput takes the fields of SchemeBase, Insurers, SchemeSettings, and PrimaryCategoryId (:96-110).
//   Core creates the settings as sent (BLL/SchemesService.cs:45, DAL/SchemeSettingData.cs:29-47).
// - Settings: {key, value} on read and on create (Models/Schemes/SchemeSetting.cs:10-15, :41-45). The read gives only
//   the settings that the access group of the reader can see (BLL/SchemeSettingsService.cs:27-37,
//   BaseApi/Models/Settings.cs:75-81). The create gives each setting the access group AdmSuperUsers
//   (SchemeSetting.cs:14, JsonIgnore).
//
// The bundle holds scheme configuration only (spec assumption 2). So the export leaves out, with the reason:
// - schemeSetLiveById: the id of a user of the source account. It names a person, and it means nothing on the target.
// - DefaultStatusChangeAllEmailTo: email addresses of people.
// - DocumentTemplateForDD and FinanceProvider: no Core code reads them, so it is not known if each holds an id or a
//   name of the source, and Assist cannot map it.
// - A setting key that Core's SchemeSettingKeys does not define: Assist cannot prove that its value holds no id and
//   no personal data.
// - A text value or a setting value that holds an email address.
// - A second value of one setting key. The bundle keeps the first, so that each key is in the bundle once.
// - A value that the create does not take, such as a number as text.
// schemeSetLiveDate and isSharedScheme go as fields (Nic, 2026-11-30).
//
// Free text, such as the description or a setting value, can hold other personal data, such as a staff name. Code
// cannot tell a name from configuration text, so the export detects an email address only. The export panel and
// summary.md warn that the bundle can hold staff names.
//
// checkBundle (check.ts) and buildManifest (manifest.ts) use isSchemeField and isSchemeSetting, so a manifest can hold
// only what this export may write.
// The name of the scheme is in the source of the manifest, and import names the new scheme. The primary and the
// secondary category are source ids, so each stays in its own field, apart from `fields`.

// Why the export left out a field or a setting. Fixed text, never record text.
export const SCHEME_LEFT_OUT_TEXT: Readonly<Record<SchemeLeftOutCode, string>> = {
  "scheme:user-id": "The field holds the id of a user of the source account. It names a person, and it means nothing on the target.",
  "scheme:email-setting": "The setting holds email addresses of people. The bundle holds scheme configuration only.",
  "scheme:template-setting":
    "The setting can name a document template of the source. SchemeServe does not say if it holds an id or a name, so Assist cannot map it on the target.",
  "scheme:unknown-meaning":
    "No SchemeServe code reads this setting, so it is not known if it holds an id or a name of the source. Assist cannot map it on the target.",
  "scheme:duplicate-setting": "SchemeServe sent this setting key more than once. The bundle keeps the first value only.",
  "scheme:unknown-setting": "SchemeServe does not define this setting key, so Assist cannot prove that its value holds no id and no personal data.",
  "scheme:email-value": "The value holds an email address. The bundle holds scheme configuration only.",
  "scheme:unreadable-value": "SchemeServe sent the value in a form that the create of a scheme does not take.",
};

type FieldKind = "text" | "date" | "integer" | "number" | "flag";

// The fields of SchemeBase that the export keeps, in the order of SchemeBase (Scheme.cs:13-94), by the camelCase name
// of Core's JSON. Name, SchemeSetLiveById, and SecondaryCategoryId are not here.
export const SCHEME_FIELDS: readonly (readonly [string, FieldKind])[] = [
  ["allowDeposit", "flag"],
  ["allowFullPremium", "flag"],
  ["allowMonthly", "flag"],
  ["autoOnCover", "flag"],
  ["autoRenew", "flag"],
  ["colourRef", "text"],
  ["defaultCommissionPercentage", "number"],
  ["defaultPolicyFee", "number"],
  ["description", "text"],
  ["direct", "flag"],
  ["disabled", "flag"],
  ["emailOnCreation", "flag"],
  ["initialMonthlyPercentage", "number"],
  ["isPremiumFinance", "flag"],
  ["isSharedScheme", "flag"],
  ["lcid", "integer"],
  ["monthlyMaxPremium", "number"],
  ["onlinePayment", "flag"],
  ["policyLengthInDays", "integer"],
  ["policyLengthInMonths", "integer"],
  ["renewable", "flag"],
  ["schemeRef", "text"],
  ["schemeSetLiveDate", "date"],
  ["taxName", "text"],
  ["viaAgent", "flag"],
];

const FIELD_KIND: ReadonlyMap<string, FieldKind> = new Map(SCHEME_FIELDS);

// The fields of SchemeBase that the export leaves out when the read holds a value, and the code of each.
const LEFT_OUT_FIELDS: ReadonlyMap<string, SchemeLeftOutCode> = new Map([["schemeSetLiveById", "scheme:user-id"]]);

const SECONDARY_CATEGORY = "secondaryCategoryId";

// Every field name of SchemeBase that the export reads, less the name, in the order of SchemeBase.
const READ_ORDER: readonly string[] = [...SCHEME_FIELDS.map(([name]) => name), ...LEFT_OUT_FIELDS.keys(), SECONDARY_CATEGORY].sort((a, b) =>
  a.toLowerCase() < b.toLowerCase() ? -1 : 1,
);

// The keys of Core's SchemeSettingKeys (SchemesApi/BLL/SchemeSettingKeys.cs:5-112), copied at e4dafc793. Compare
// this list again when Core's SchemeSettingKeys changes.
export const SCHEME_SETTING_KEYS: ReadonlySet<string> = new Set([
  "ActivateExternalPayments",
  "AddressCountyName",
  "AddressLookup",
  "AdjustableByAgentsAndClients",
  "AllowAgentsAndClientsToReportClaims",
  "AllowAgentsToShare",
  "AllowBrokerToStartCover",
  "AllowChequeBank",
  "AllowClientRequoteOnCancellations",
  "AllowDayOfMonthChoice",
  "AllowInvoice",
  "AllowPayPalPayments",
  "AllowRateLocking",
  "AllowRequoteOnRenewals",
  "AllowSagePayTestPayments",
  "AllowSameCaseRequoteOnRenewals",
  "AllowSchemeSharersToViewCalculationPage",
  "AllowZeroPremium",
  "AllSchemeVisibility",
  "AlwaysShowQuickQuoteSummary",
  "AttachAllDocumentsToEmails",
  "AutomaticallyInviteAgents",
  "ClaimTypesExcessesShared",
  "CustomSchemeVisibility",
  "DaysQuoteValid",
  "DaysToAllowRenewalsBeforeExpiry",
  "DefaultStatusChangeAllEmailTo",
  "DepositPaymentCalculation",
  "DepositPaymentFixedCharge",
  "DepositPaymentMonthlyMultiple",
  "DepositPaymentPercentage",
  "DepositPaymentRequired",
  "DevelopmentMode",
  "DirectDebitCancelScheduleAfterFail",
  "DirectDebitCreateCancellation",
  "DirectDebitOnTransFailLapsed",
  "DirectDebitPayment",
  "DirectDebitRetryAfterDays",
  "DocumentTemplateForDD",
  "DoNotChangeExpiryDate",
  "DoNotProRataMTA",
  "DoNotReAddClearedReferralsAtAdjustment",
  "DoNotReAddClearedReferralsAtFirstPremium",
  "DoNotReAddClearedReferralsAtRenewal",
  "EnableAggregation",
  "FinanceProvider",
  "FreeInsurancePeriodEnabled",
  "FreeInsurancePeriodInMonths",
  "HideCalculationPageFromNonAdministrators",
  "HideCalculationViewBelowAccessGroup",
  "HidePaymentOutstandingBox",
  "InceptionDateBackDated",
  "InceptionDateDaysInFuture",
  "InceptionDateIncludesTime",
  "InceptionDateMultipleTimeZones",
  "InceptionDateSelectedTimeZones",
  "InitialPaymentCalculation",
  "InitialPaymentDueImmediately",
  "InitialPaymentFixedCharge",
  "InitialPaymentIsDeposit",
  "InitialPaymentMonthlyMultiple",
  "InitialPaymentPercentage",
  "InitialPaymentRequired",
  "InstallmentsFixedNumber",
  "InstallmentsInterestRate",
  "InstallmentsLoadFirstIfRequired",
  "InstallmentsPaymentDaysOfMonth",
  "IsDocumentsShared",
  "IsEndorsementsShared",
  "IsForPublishOnCommunityWebsites",
  "IsPaymentMethodsShared",
  "IsReportsShared",
  "IsUsePaymentDetailsFromSharee",
  "IsUserPermissionRequired",
  "LapseAfterDays",
  "LapseRenewalOnNoPaymentAvailable",
  "LapseRenewalOnPaymentFailure",
  "LedgerMoneyPaymentDirection",
  "LockAllRatesAtMTA",
  "LockAllRatesAtRenewal",
  "LockAllRatesAtRenewalOrMTA",
  "MonthlyCardPaymentsCancelScheduleAfterFail",
  "MonthlyCardPaymentsCreateCancellation",
  "MonthlyCardPaymentsOnTransFailLapsed",
  "MonthlyCardPaymentsPayment",
  "MonthlyCardPaymentsRetryAfterDays",
  "MonthlyMinimumPremium",
  "NTUAfterDays",
  "OnCoverUserMode",
  "OpenEndedExpiryDate",
  "PerilLookup",
  "PersistRatesAtMta",
  "PostcodeName",
  "PostcodeRegex",
  "QuoteMetaDescription",
  "RateMainBeforeAddOns",
  "RatingVersion",
  "RenewableByAgents",
  "RenewableByAgentsAndClients",
  "RenewableByClients",
  "RestrictBackdating",
  "RetainEndorsementsOnRequote",
  "SendEmailsWhenBuyingSavedQuotes",
  "ShowPaymentStatusOnCase",
  "ShowPostQuoteOnReferred",
  "UseCurrentQuotationTemplateForAdjustments",
  "UseElavonTestPayments",
  "UsePaymentDetailsFromMasterNotSharer",
]);

// The settings of a defined key that the export leaves out, and the code of each.
const LEFT_OUT_SETTINGS: ReadonlyMap<string, SchemeLeftOutCode> = new Map([
  ["DefaultStatusChangeAllEmailTo", "scheme:email-setting"],
  ["DocumentTemplateForDD", "scheme:template-setting"],
  ["FinanceProvider", "scheme:unknown-meaning"],
]);

// An email address anywhere in the text.
const EMAIL = /[^\s@]+@[^\s@]+\.[^\s@]+/;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isPositiveId(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value > 0;
}

// True when the value has the type of the field. A name that is not in SCHEME_FIELDS gives false. A date is the text
// that Core sends for a DateTime.
export function isSchemeFieldValue(name: string, value: unknown): value is SchemeField["value"] {
  switch (FIELD_KIND.get(name)) {
    case "text":
    case "date":
      return typeof value === "string";
    case "integer":
      return typeof value === "number" && Number.isInteger(value);
    case "number":
      return typeof value === "number" && Number.isFinite(value);
    case "flag":
      return typeof value === "boolean";
    default:
      return false;
  }
}

// A field that the bundle may hold: one of SCHEME_FIELDS, with its type, and with no email address in its text.
export function isSchemeField(name: string, value: unknown): value is SchemeField["value"] {
  return isSchemeFieldValue(name, value) && !(typeof value === "string" && EMAIL.test(value));
}

// A plain setting key: letters, digits, and "_". Nic, 2026-11-30: a key that SchemesApi's SchemeSettingKeys does not
// define is kept and listed, because other Core services read such keys (for example AddressLookupProvider in
// AddressCloudApi/BLL/AddressCloudService.cs, LedgerInsurersPayable in AccountingPreloadApi/BLL/PreloadService.cs).
const SETTING_KEY = /^[A-Za-z][A-Za-z0-9_]{0,99}$/;
export function isSettingKey(key: string): boolean {
  return SCHEME_SETTING_KEYS.has(key) || SETTING_KEY.test(key);
}

// A key that the bundle holds but that SchemesApi does not define. summary.md lists each one.
export function isUndefinedSettingKey(key: string): boolean {
  return !SCHEME_SETTING_KEYS.has(key);
}

// A setting that the bundle may hold: a plain key that the export does not leave out, and a value
// that is text with no email address, or null. checkBundle and buildManifest also refuse a key twice.
export function isSchemeSetting(value: unknown): value is SchemeSetting {
  if (!isObject(value) || typeof value.key !== "string") return false;
  if (!isSettingKey(value.key) || LEFT_OUT_SETTINGS.has(value.key)) return false;
  return value.value === null || (typeof value.value === "string" && !EMAIL.test(value.value));
}

function leftOut(item: SchemeLeftOut["item"], name: string, code: SchemeLeftOutCode): SchemeLeftOut {
  return { item, name, code, reason: SCHEME_LEFT_OUT_TEXT[code] };
}

function settingOf(value: unknown): SchemeSetting | SchemeLeftOut {
  if (!isObject(value) || typeof value.key !== "string" || value.key === "") return leftOut("setting", "", "scheme:unreadable-value");
  const key = value.key;
  const code = LEFT_OUT_SETTINGS.get(key);
  if (code !== undefined) return leftOut("setting", key, code);
  // A key that is not a plain name keeps the old code, so that the text of the summary stays true.
  if (!isSettingKey(key)) return leftOut("setting", key, "scheme:unknown-setting");
  const setting = value.value;
  if (setting !== null && typeof setting !== "string") return leftOut("setting", key, "scheme:unreadable-value");
  if (typeof setting === "string" && EMAIL.test(setting)) return leftOut("setting", key, "scheme:email-value");
  return { key, value: setting };
}

// The scheme record of the bundle from the read of GET /schemes/{id} and the insurers of the scheme.
// A primary category that is not an id gives the source id 0, and import then asks for a category.
// Core has no route that gives the name of a category, so each category name is empty.
export function schemeRecord(read: Readonly<Record<string, unknown>>, insurers: readonly BundleInsurer[]): BundleScheme {
  const primaryCategory: NamedSourceId = { sourceId: isPositiveId(read.primaryCategoryId) ? read.primaryCategoryId : 0, name: "" };
  const fields: SchemeField[] = [];
  const left: SchemeLeftOut[] = [];
  let secondaryCategory: NamedSourceId | undefined;

  for (const name of READ_ORDER) {
    const value = read[name];
    if (value === undefined || value === null) continue;
    const code = LEFT_OUT_FIELDS.get(name);
    if (code !== undefined) {
      if (value !== false) left.push(leftOut("field", name, code));
    } else if (name === SECONDARY_CATEGORY) {
      if (isPositiveId(value)) secondaryCategory = { sourceId: value, name: "" };
      else left.push(leftOut("field", name, "scheme:unreadable-value"));
    } else if (!isSchemeFieldValue(name, value)) left.push(leftOut("field", name, "scheme:unreadable-value"));
    else if (typeof value === "string" && EMAIL.test(value)) left.push(leftOut("field", name, "scheme:email-value"));
    else fields.push({ name, value });
  }

  const settings: SchemeSetting[] = [];
  const keys = new Set<string>();
  const readSettings: unknown[] = Array.isArray(read.schemeSettings) ? read.schemeSettings : [];
  for (const entry of readSettings) {
    const setting = settingOf(entry);
    if (!("key" in setting)) left.push(setting);
    else if (keys.has(setting.key)) left.push(leftOut("setting", setting.key, "scheme:duplicate-setting"));
    else {
      keys.add(setting.key);
      settings.push(setting);
    }
  }

  return {
    primaryCategory,
    insurers: [...insurers],
    ...(secondaryCategory ? { secondaryCategory } : {}),
    fields,
    settings,
    leftOut: left,
  };
}
