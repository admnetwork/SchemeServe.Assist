import type { SuggestedQuestion } from "../../src/domain/build/spec-suggest";

// A made-up reply of the suggestion call for specification.txt, for the tests only. A person wrote it. It has one question
// for each case of SUPPORTED_QUESTIONS, in that order. No model gave it, so it says nothing about the quality of a model.

const property = { table: "Prop", page: null };
const policy = { table: null, page: "PageC" };

export const SUGGESTED: SuggestedQuestion[] = [
  { quotes: ["Default limit should be GBP 5,000,000 unless the MGA confirms otherwise"], question: "Which property owners liability limit is required?", controlType: "DropDown", options: ["GBP 2,000,000", "GBP 5,000,000", "GBP 10,000,000"], ...policy, reason: "The price of the cover depends on the limit, and no question asks for it." },
  { quotes: ["Only available where the insured has employees"], question: "Does the insured have employees who do manual work?", controlType: "YesNo", options: [], ...policy, reason: "The cover and its price depend on the employees and their work." },
  { quotes: ["Property is in Northern Ireland without prior underwriter agreement"], question: "In which country is the property?", controlType: "DropDown", options: ["England", "Wales", "Scotland", "Northern Ireland", "Other"], ...property, reason: "Two rules decline a property because of its country." },
  { quotes: ["Property is awaiting demolition"], question: "Is the property awaiting demolition?", controlType: "YesNo", options: [], ...property, reason: "The rule declines such a property." },
  { quotes: ["Property is derelict or not wind and watertight"], question: "Is the property derelict, or not wind and watertight?", controlType: "YesNo", options: [], ...property, reason: "The general state of repair does not give this answer." },
  { quotes: ["Property is used for illegal activity, adult entertainment, nightclub, waste processing, chemical, or high-fire-risk trade"], question: "Is the property used for illegal activity, adult entertainment, a nightclub, waste processing, chemicals, or a trade with a high fire risk?", controlType: "YesNo", options: [], ...property, reason: "The rule declines these uses, and the occupancy type does not name them." },
  { quotes: ["Property unoccupied over 180 days without agreed renovation or management plan"], question: "Is there an agreed renovation or management plan for the unoccupied property?", controlType: "YesNo", options: [], ...property, reason: "The rule applies only with no agreed plan." },
];
