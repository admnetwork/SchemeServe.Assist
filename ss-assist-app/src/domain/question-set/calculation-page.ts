// The calculation page. Source: ../SchemeServe.Core at 247c7db46.
// SER is SchemeServe.QuestionSetsApi/BLL/QuestionSetSerializerService.cs.
// When the set has no page with this id, the serializer adds the page after the last page (SER:924-936).

// The page id. The match is case-sensitive. SchemeServe.QuestionSetsApi/Models/QuestionSets/QuestionPage.cs:42.
export const CALCULATION_PAGE_ID = "PageCalculation";

// The question names of the page, in Core's order. The page has no columns and no composite questions.
// SchemeServe.QuestionSetsApi/Models/QuestionSets/QuestionPage.cs:46-166.
export const CALCULATION_PAGE_NAMES: readonly string[] = [
  "BasicPremiumTotal",
  "PackageDiscount",
  "TotalPremiumNet",
  "IPT",
  "PolicyFee",
  "TotalPremium",
  "CommissionFromInsurer",
  "Commission",
  "DueFromBroker",
];
