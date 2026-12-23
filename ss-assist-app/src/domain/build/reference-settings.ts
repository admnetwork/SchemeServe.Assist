import type { BundleScheme } from "../bundle/types";

// The fields and the settings of the reference scheme that the new scheme gets, by their effect (slice 11 Task 15). The
// hand-over step shows each one with an effect in an open list, so that the person sees it before the import.
//
// The meaning comes from Core. Core's code reads few of the keys, so most classes come from the name of the key and its
// value type (SchemesApi/BLL/SchemeSettingKeys.cs, SchemesApi/BLL/SchemeSettingsValidator.cs). A key that Core does not
// define, or whose name does not tell the effect, is "unknown". The open list has it too.
// These classes come from code that reads the key. CRCS is QuoteApi/BLL/CaseRecordCreationService.cs, and SDB is
// SchemesApi/DAL/SchemesDb.cs.
// - emailOnCreation sends an email for each new quote (CRCS:2184-2241). With AllSchemeVisibility, each user of the account
//   gets it (CRCS:2188).
// - direct, viaAgent, and disabled decide if the public, clients, and agents see the scheme (SDB:84-96, :203-215).
// - isSharedScheme puts the scheme in the list of shared schemes (SDB:179, :230).
// - The keys that end with "Shared" and AllowSchemeSharersToViewCalculationPage give the sharers access
//   (SchemeSharesApi/DAL/SchemeSharingRequestsDb.cs:112-148).

export type SettingEffect = "email" | "payment" | "share" | "automatic" | "price" | "unknown" | "other";
export type OpenEffect = Exclude<SettingEffect, "other">;

const NAMES: Readonly<Record<Exclude<SettingEffect, "unknown">, readonly string[]>> = {
  email: ["emailOnCreation", "AllSchemeVisibility", "AttachAllDocumentsToEmails", "DefaultStatusChangeAllEmailTo", "SendEmailsWhenBuyingSavedQuotes"],
  payment: [
    "allowDeposit", "allowFullPremium", "allowMonthly", "initialMonthlyPercentage", "isPremiumFinance", "monthlyMaxPremium", "onlinePayment",
    "ActivateExternalPayments", "AllowChequeBank", "AllowDayOfMonthChoice", "AllowInvoice", "AllowPayPalPayments", "AllowSagePayTestPayments",
    "DepositPaymentCalculation", "DepositPaymentFixedCharge", "DepositPaymentMonthlyMultiple", "DepositPaymentPercentage", "DepositPaymentRequired",
    "DirectDebitCancelScheduleAfterFail", "DirectDebitCreateCancellation", "DirectDebitOnTransFailLapsed", "DirectDebitPayment", "DirectDebitRetryAfterDays",
    "DocumentTemplateForDD", "FinanceProvider", "FreeInsurancePeriodEnabled", "FreeInsurancePeriodInMonths",
    "InitialPaymentCalculation", "InitialPaymentDueImmediately", "InitialPaymentFixedCharge", "InitialPaymentIsDeposit", "InitialPaymentMonthlyMultiple",
    "InitialPaymentPercentage", "InitialPaymentRequired",
    "InstallmentsFixedNumber", "InstallmentsInterestRate", "InstallmentsLoadFirstIfRequired", "InstallmentsPaymentDaysOfMonth",
    "IsUsePaymentDetailsFromSharee", "LedgerMoneyPaymentDirection",
    "MonthlyCardPaymentsCancelScheduleAfterFail", "MonthlyCardPaymentsCreateCancellation", "MonthlyCardPaymentsOnTransFailLapsed", "MonthlyCardPaymentsPayment",
    "MonthlyCardPaymentsRetryAfterDays", "UseElavonTestPayments", "UsePaymentDetailsFromMasterNotSharer",
  ],
  share: [
    "direct", "disabled", "isSharedScheme", "viaAgent", "AllowAgentsToShare", "AllowSchemeSharersToViewCalculationPage", "ClaimTypesExcessesShared",
    "IsDocumentsShared", "IsEndorsementsShared", "IsForPublishOnCommunityWebsites", "IsPaymentMethodsShared", "IsReportsShared",
  ],
  automatic: ["autoOnCover", "autoRenew", "AutomaticallyInviteAgents", "LapseAfterDays", "LapseRenewalOnNoPaymentAvailable", "LapseRenewalOnPaymentFailure", "NTUAfterDays"],
  price: ["defaultCommissionPercentage", "defaultPolicyFee", "taxName", "MonthlyMinimumPremium"],
  other: [
    "colourRef", "description", "lcid", "policyLengthInDays", "policyLengthInMonths", "renewable", "schemeRef", "schemeSetLiveDate",
    "AddressCountyName", "AddressLookup", "AdjustableByAgentsAndClients", "AllowAgentsAndClientsToReportClaims", "AllowBrokerToStartCover",
    "AllowClientRequoteOnCancellations", "AllowRateLocking", "AllowRequoteOnRenewals", "AllowSameCaseRequoteOnRenewals", "AllowZeroPremium",
    "AlwaysShowQuickQuoteSummary", "DaysQuoteValid", "DaysToAllowRenewalsBeforeExpiry", "DoNotChangeExpiryDate", "DoNotProRataMTA",
    "DoNotReAddClearedReferralsAtAdjustment", "DoNotReAddClearedReferralsAtFirstPremium", "DoNotReAddClearedReferralsAtRenewal",
    "HideCalculationPageFromNonAdministrators", "HideCalculationViewBelowAccessGroup", "HidePaymentOutstandingBox",
    "InceptionDateBackDated", "InceptionDateDaysInFuture", "InceptionDateIncludesTime", "InceptionDateMultipleTimeZones", "InceptionDateSelectedTimeZones",
    "LockAllRatesAtMTA", "LockAllRatesAtRenewal", "LockAllRatesAtRenewalOrMTA", "OnCoverUserMode", "OpenEndedExpiryDate", "PersistRatesAtMta",
    "PostcodeName", "PostcodeRegex", "RenewableByAgents", "RenewableByAgentsAndClients", "RenewableByClients", "RestrictBackdating",
    "RetainEndorsementsOnRequote", "ShowPaymentStatusOnCase", "ShowPostQuoteOnReferred", "UseCurrentQuotationTemplateForAdjustments",
  ],
};

const EFFECTS: ReadonlyMap<string, SettingEffect> = new Map(Object.entries(NAMES).flatMap(([effect, names]) => names.map((name) => [name, effect as SettingEffect] as const)));

export function effectOf(name: string): SettingEffect {
  return EFFECTS.get(name) ?? "unknown";
}

export type SettingItem = { name: string; value: string };
export type ReferenceSettings = { open: { effect: OpenEffect; items: SettingItem[] }[]; other: SettingItem[] };

const OPEN_ORDER: readonly OpenEffect[] = ["email", "payment", "share", "automatic", "price", "unknown"];

export function referenceSettings({ fields = [], settings = [] }: BundleScheme): ReferenceSettings {
  const items = [...fields.map(({ name, value }) => ({ name, value: String(value) })), ...settings.map(({ key, value }) => ({ name: key, value: value ?? "" }))]
    // The empty description and the empty reference do not come from the reference scheme (newSchemeFields).
    .filter(({ name }) => name !== "description" && name !== "schemeRef");
  const of = (effect: SettingEffect) => items.filter(({ name }) => effectOf(name) === effect);
  return { open: OPEN_ORDER.map((effect) => ({ effect, items: of(effect) })).filter((group) => group.items.length > 0), other: of("other") };
}
