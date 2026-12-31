// Each fact of the SchemeServe rating engine that build-rating.ts and price.ts rely on, slice 12 Part B Task 18.
//
// Core has no source for the engine. An agent read a decompiled copy of the package admSchemeServeDBLib, version
// 4.0.0-ci-2026-08-07.1, on 2026-12-30. Core uses a later build. The facts are in our own words, and the source names the
// class and the method. Two calculations in Assist can agree and still have the same wrong fact. Only a price that Nic
// makes on dev can show that a fact is right: put the date in confirmedOnDev then.
//
// T1, T2, T4, and T8 are the cases of test/rating-key.ts.

export type EngineFact = { id: string; fact: string; source: string; check: string; confirmedOnDev?: string };

export const ENGINE_FACTS: readonly EngineFact[] = [
  { id: "F1", fact: "A condition with the value NOT_USED matches each answer.", source: "RateTable.CheckConditionMatch", check: "T1: the claims row for no claims has NOT_USED for the total." },
  { id: "F2", fact: "A text condition matches with no case and with no space at the ends. A blank answer is the text null.", source: "RateTable.CheckConditionMatch", check: "T1: House and the construction give the rate." },
  { id: "F3", fact: "A number matches a range that includes its two ends.", source: "RateTable.CheckConditionMatch", check: "T4 with 31 and with 90 days: both have the 25% loading." },
  { id: "F4", fact: "A condition that Assist posts with no range has the stored range 0 to 0, so an answer of 0 matches it.", source: "RateTable.CheckConditionMatch, with the range columns of SchemeServe.RatingsApi/Models/Dbo.cs:97-98", check: "Not in the four cases. The build refuses a list with the answer 0." },
  { id: "F5", fact: "Each row that matches runs, in order. The conditions are read before the first row runs. A row with no condition always runs.", source: "RateTable.GetActionsToExecute", check: "T8 with a total of 12,000: two rows match, and the loading is still 15%." },
  { id: "F6", fact: "The result of a charge is its cover x its rate / 100.", source: "Answer.CalculateResult", check: "T1: 400,000 at 0.085 gives 340.00." },
  { id: "F7", fact: "A condition on a property column runs the actions for that property only. With no such condition, a plain number or the formula of a property column sets each property.", source: "RateTable.ExecuteMatches, RateTableRowAction.SetAnswerProperty", check: "T2: the two properties have different rates, and the reset sets both." },
  { id: "F8", fact: "The loadings of a property run in the order of the question set, each one on the result of the one before. Each one is rounded to 4 places.", source: "MultiRowDataRowRiskGroupModel.CalculateDiscounts", check: "A property with 45 days unoccupied and Grade II: 25% and then 10% give 37.5%." },
  { id: "F9", fact: "The basic premium of a risk group is the sum of its charges and property loadings, each one rounded to 4 places. The sum is rounded to 2.", source: "RiskGroup.CalculateBasicTotal", check: "T2: buildings 490.00 and contents 65.00 before the discount." },
  { id: "F10", fact: "The loadings of a risk group run in order on its net premium. Each one is rounded to 6 places, and the net to 2. A negative rate takes the amount off.", source: "RiskGroup.CalculateDiscounts", check: "T1: the discount for no claims is a loading of -10, and the net is 306.00." },
  { id: "F11", fact: "The net premium of the policy is the sum of the net premiums of the risk groups, rounded to 2 places.", source: "Endorsement.UpdateTotals", check: "T2: 441.00 and 58.50 give 499.50." },
  { id: "F12", fact: "IPT is the net premium of the policy x the IPT rate / 100, rounded to 2 places. The policy fee is not in it.", source: "Endorsement.UpdateTotals", check: "T1: IPT is 36.72, not 42.72." },
  { id: "F13", fact: "SetMinNet sets the loading AutoLoad_Total_Main to 0, updates the totals, and then sets it to the missing amount. It raises a premium of zero too.", source: "Endorsement.SetMinimumNetPremium", check: "T1 with a sum insured of 100,000: the net is 250.00." },
  { id: "F14", fact: "The insurer commission is the net premium of each risk group x its rate / 100. It does not change the premium.", source: "RiskGroup.CalculateNetTotal", check: "T1: the insurer commission is 76.50, and the total stays 392.72." },
  { id: "F15", fact: "The tables run in the order of their run index, and the totals update after each table that ran an action.", source: "RateTableCollection.RunRating", check: "T1 with a sum insured of 100,000: the minimum sees the premium after the discount." },
  { id: "F16", fact: "A new case takes the policy fee and the IPT rate of the scheme, and then the rating can change them. SetFee clears the rate.", source: "SchemeServe.QuoteApi/BLL/CaseRecordCreationService.cs:688-698, Answer.SetProperty", check: "T1 on a scheme with another fee: the fee of the case is 50.00." },
  { id: "F17", fact: "A half is rounded away from zero in each place.", source: "MathExtensions.RoundUp, Endorsement.UpdateTotals", check: "A house with a sum insured of 588,100 and one claim of 500: the net is 499.89." },
  { id: "F18", fact: "A price needs a default insurer for the risk group Main. The engine leaves out an insurer with a price of zero, unless it is the default insurer.", source: "Rating.SetCheapestRates", check: "T1: the case has a price at all." },
];
