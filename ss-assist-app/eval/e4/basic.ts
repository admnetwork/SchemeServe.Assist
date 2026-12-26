// The basic questions of the E4 specification (slice 11 Task 35). A question is basic when a case can be set up, priced, or accepted
// wrongly without it: who, what, and when, each question that the rating uses, and each question that a referral or a decline uses.
//
// This list is a PROPOSAL of an agent. Nic asked on 2026-12-26 that "nothing basic is missed", and he did not approve the list yet.
// basic-questions.md is the sheet for Nic and Ben. basic.test.ts makes it from this file. After a change here, run the test with -u.

// Who approved the list, and the date. Null until Nic or Ben approves it.
export const BASIC_APPROVAL: { by: string; date: string } | null = null;

// The words of specification.txt that need the answer, and the number of their section.
export type BasicSource = { section: string; quote: string };
// doubt: why the choice is not certain. Nic or Ben decides it.
export type BasicChoice = { basic: boolean; why: string; from: BasicSource[]; doubt?: string };

const at = (section: string, quote: string): BasicSource => ({ section, quote });
const refer = (quote: string) => at("7.1", quote);
const decline = (quote: string) => at("7.2", quote);
const yes = (why: string, from: BasicSource[], doubt?: string): BasicChoice => ({ basic: true, why, from, ...(doubt === undefined ? {} : { doubt }) });
const no = (why: string, doubt?: string): BasicChoice => ({ basic: false, why, from: [], ...(doubt === undefined ? {} : { doubt }) });

const DECLARATION = yes("The answer No refers the case.", [refer("| R22 | Any declaration answered No, unless decline applies |")]);

export const BASIC_QUESTIONS: Readonly<Record<string, BasicChoice>> = {
  Q1: yes("It says who the insured is.", [at("5.1", "Legal name of the insured")]),
  Q2: no("No rule and no rate uses it. It only decides if the company number is necessary.", "It is a part of who the insured is."),
  Q3: no("No rule and no rate uses it."),
  Q4: no("It is a contact detail."),
  Q5: no("It is a contact detail."),
  Q6: no("It is a contact detail."),
  Q7: no("It is a contact detail."),
  Q8: no("No rule and no rate uses it. The documents show it."),
  Q9: no("No rule and no rate uses it, and it is optional."),
  Q10: yes("It says when cover starts, and it selects the version of the rates.", [at("5.2", "Used for quote, documents, rating version, and policy period")]),
  Q11: yes("It sets the end of the policy. The price of a mid-term adjustment uses that date.", [at("6.9", "from the effective date of the adjustment to policy expiry")], "The list has only 12 months, so a case with no such question can still be right."),
  Q12: yes("The answer Yes refers the case.", [refer("| R1 | Prior insurance declined, cancelled, voided, or special terms imposed |")]),
  Q13: yes("The answer Yes refers the case.", [refer("| R2 | Criminal conviction, bankruptcy, insolvency, CCJ, or IVA disclosed |")]),
  Q14: yes("The answer Yes declines the case.", [decline("| DCL1 | Proposer has had insurance refused or cancelled for fraud, misrepresentation, or non-disclosure |")]),
  Q15: yes("The answer No declines the case.", [decline("| DCL2 | Proposer has no insurable interest in the property |")]),
  P1: yes("It says what property we insure.", [at("5.3", "Full risk address")]),
  P2: yes("It gives the rating territory. It also tells if the property is outside the territory, which refers or declines the case.", [at("5.3", "Used for rating territory and flood/subsidence referral checks"), refer("| R3 | Any property outside England, Wales, or Scotland |"), decline("| DCL3 | Property is outside the United Kingdom |"), decline("| DCL4 | Property is in Northern Ireland without prior underwriter agreement |")]),
  P3: yes("The buildings rate depends on it.", [at("6.2", "| House | GBP 0.85 |")]),
  P4: yes("The contents rate depends on it, and an HMO refers.", [at("6.3", "| Residential let | GBP 2.00 |"), refer("| R11 | HMO occupancy |")]),
  P5: no("No rule and no rate uses it.", "An underwriter can want it for some tenants, but the specification does not say so."),
  P6: yes("The specification uses it for an age referral.", [at("5.3", "Used for age referral")], "No rule gives the age that refers. Only a warning uses the year (before 1900)."),
  P7: yes("Non-standard construction refers, and it has no rate.", [refer("| R7 | Non-standard construction |"), at("6.2", "| Property type | Standard construction | Non-standard construction |")]),
  P8: yes("It sets a loading, and more than 50% refers.", [refer("| R8 | Flat roof over 50% |"), at("6.7", "| Flat roof between 25% and 50% | 10% loading |")]),
  P9: yes("A listed building refers, and Grade II has a loading.", [refer("| R9 | Listed Grade II building |"), refer("| R10 | Listed Grade II* or Grade I building |"), at("6.7", "| Listed Grade II | 10% loading and referral |")]),
  P10: yes("More than 5 storeys refers.", [at("5.3", "Referral over 5 storeys")]),
  P11: no("No rule and no rate uses it.", "It gives the size of a block or an HMO, but the specification does not use the size."),
  P12: yes("The answer No refers the case.", [refer("| R15 | Property not in good repair |")]),
  P13: yes("It brings up the value of the works, which refers or declines. It also adds an endorsement.", [at("5.3", "Yes triggers follow-up questions and referral if above threshold")]),
  P14: no("No rule and no rate uses it."),
  P15: yes("More than GBP 25,000 refers, and more than GBP 100,000 declines.", [refer("| R14 | Building works contract value over GBP 25,000 |"), decline("| DCL8 | Building works contract value exceeds GBP 100,000 without prior agreement |")]),
  P16: yes("It brings up the questions about an unoccupied property, and it adds an endorsement.", [at("5.3", "Yes triggers unoccupancy questions and endorsement")]),
  P17: yes("The number of days refers, declines, or sets a loading.", [refer("| R12 | Unoccupied over 30 days |"), refer("| R13 | Unoccupied over 90 days |"), decline("| DCL9 | Property unoccupied over 180 days without agreed renovation or management plan |"), at("6.7", "| Property unoccupied 31 to 90 days | 25% loading, referral, and endorsement |")]),
  P18: yes("The answer No refers the case.", [at("5.3", "| P18 | Is the property inspected at least every 7 days while unoccupied? | Yes/No | Conditional | No triggers referral |")]),
  P19: yes("The answer No refers the case.", [at("5.3", "| P19 | Are all services isolated while unoccupied except those needed for alarms/heating? | Yes/No | Conditional | No triggers referral |")]),
  P20: yes("The buildings price is a rate on this amount. A high amount refers, and zero declines.", [at("6.1", "| Buildings | Buildings sum insured x rate |"), refer("| R5 | Total buildings sum insured over GBP 5,000,000 |"), refer("| R6 | Any single property buildings sum insured over GBP 1,500,000 |"), decline("| DCL10 | Buildings sum insured is zero where buildings cover is requested |")]),
  P21: yes("The contents price is a rate on this amount, and zero declines.", [at("6.1", "| Contents | Contents sum insured x rate |"), decline("| DCL11 | Contents sum insured is zero where contents cover is requested |")]),
  P22: yes("It is the amount of the cover.", [at("5.3", "Required where loss of rent selected")], "No rule uses it. The price is a percentage of the buildings premium, so it does not use this amount."),
  P23: yes("The answer No refers a building of more than GBP 1,000,000.", [at("5.3", "No triggers referral if buildings SI exceeds GBP 1,000,000")]),
  P24: yes("The specification uses it for a discount.", [at("5.3", "Used for discount/endorsement")], "The discount depends on the type of alarm, which is the next question."),
  P25: yes("A monitored alarm and a police response alarm have a discount.", [at("6.7", "| Monitored alarm | 5% discount on theft-exposed covers |"), at("6.7", "| Police response alarm | 7.5% discount on theft-exposed covers |")]),
  P26: yes("The answer No refers, adds a loading, and adds an endorsement.", [at("6.7", "| No minimum security protections | 10% loading, referral, and endorsement |")]),
  P27: yes("The answer Yes refers the case.", [refer("| R16 | Flood history or flood concern declared |")]),
  P28: yes("The answer Yes refers the case.", [refer("| R17 | Subsidence, landslip, or heave history declared |")]),
  P29: yes("Without it, nobody hears about the claims at one property.", [at("5.3", "Yes triggers claims details")], "The claims rules and rates use the number and the total of the claims, which are other questions."),
  P30: no("No rule and no rate uses the details.", "An underwriter reads the details when the claims refer."),
  C1: yes("It decides if we insure and price the buildings. A case with no buildings and no contents declines.", [decline("| DCL12 | Neither buildings nor contents cover is selected |")]),
  C2: yes("It decides if we insure and price the contents. A case with no buildings and no contents declines.", [decline("| DCL12 | Neither buildings nor contents cover is selected |")]),
  C3: yes("It decides if we insure and price the cover.", [at("6.4", "| GBP 5,000,000 | GBP 50 |")]),
  C4: yes("It decides if we insure and price the cover.", [at("6.5", "| Required for clerical/property management employees only | GBP 150 |")]),
  C5: yes("It decides if we insure and price the cover.", [at("6.6", "| Loss of rent | 10% of buildings premium, subject to minimum GBP 50 |")]),
  C6: yes("The answer Yes refers the case.", [refer("| R20 | Terrorism cover requested |")]),
  C7: yes("It decides if we insure and price the cover.", [at("6.6", "| Legal expenses | GBP 35 flat add-on premium |")]),
  C8: yes("It decides if we insure and price the cover.", [at("6.6", "| Accidental damage | 15% of buildings and contents premium for the relevant property |")]),
  CL1: yes("No claims gives a discount, and the answer Yes brings up the claims table.", [at("6.7", "| No claims in last 5 years | 10% discount |"), at("5.5", "Yes triggers claims table")]),
  CL2: no("No rule and no rate uses the table itself. They use the number and the total of the claims.", "SchemeServe can calculate the number and the total from this table. If it does, the table is basic."),
  CL3: yes("The total refers the case, or it sets a loading.", [refer("| R19 | Total incurred claims over GBP 25,000 |"), at("6.7", "| Two claims or total claims GBP 10,000 to GBP 25,000 | 15% loading and referral |")]),
  CL4: yes("Two claims refer the case, and they set a loading.", [refer("| R18 | Two or more claims in last 5 years |"), at("6.7", "| Two claims or total claims GBP 10,000 to GBP 25,000 | 15% loading and referral |")]),
  D1: DECLARATION,
  D2: DECLARATION,
  D3: DECLARATION,
  D4: DECLARATION,
  D5: DECLARATION,
  D6: DECLARATION,
};

export const isBasic = (ref: string): boolean => BASIC_QUESTIONS[ref]?.basic ?? false;

// The referral and decline rules that need an answer that none of the 63 questions gives.
export const RULES_WITH_NO_QUESTION: Readonly<Record<string, string>> = {
  R4: "The number of properties. SchemeServe counts the properties of the case.",
  R21: "The kind of work of the employees.",
  DCL5: "A property that awaits demolition.",
  DCL6: "A property that is derelict, or not wind and watertight.",
  DCL7: "A prohibited use of the property.",
};
