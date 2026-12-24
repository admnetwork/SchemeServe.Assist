// The answer key of E4 (slice 11 Task 30): one item for each numbered requirement of sections 5.1 to 5.6 of
// specification.txt. The source is the text of the specification, never expected-set.json. Where the SchemeServe rules
// (docs/schemeserve-rules.md) ask for another type than the word of the specification, the key follows the rules.
//
// answer-key.md is the review sheet for the expert. answer-key.test.ts makes it from this file. After a change here, run
// the test with -u. README.md gives the scoring rules.

import type { RuleId } from "../../src/domain/build/schemeserve-rules";
import type { ControlType } from "../../src/domain/question-set/control-types";

// The key is a draft until an expert approves it. Put the name and the date here.
export const KEY_APPROVAL: { by: string; date: string } | null = null;

// - page: a question of the policy, on any page.
// - property: a question of the MultiPage that repeats for each property.
// - property-table: a table of the policy with a column that names the property. A MultiPage cannot hold a table.
export type Place = "page" | "property" | "property-table";

// The question shows when the question ref has one of the answers.
export type ShowWhen = { ref: string; answers: string[] };

// Each word group holds words with the same use. A text matches when it has a word of each group and no word of not. A
// match by words only finds a question that a person must check. It never counts as built.
export type Words = { words: string[][]; not?: string[] };

// Each option is a list of accepted spellings. The first one is the spelling of the specification.
export type KeyOption = string[];

export type KeyItem = Words & {
  ref: string;
  text: string;
  // Other wordings that the expert accepts. A question with a wording that is not here does not count as built.
  accepted?: string[];
  types: readonly ControlType[];
  options?: KeyOption[];
  // Options that a build can have in addition.
  otherOptions?: KeyOption[];
  // either: the specification does not decide it.
  required: boolean | "either";
  // The question shows in one of these cases only. With no showWhen, it always shows.
  showWhen?: ShowWhen[];
  // The question can always show, or show in these cases only.
  mayShowWhen?: ShowWhen[];
  places: readonly Place[];
  // - reworded: a question with other words matches only in the right place.
  // - always: the question matches only in the right place.
  // Two questions about claims can have the same words, and only the place separates them.
  placeDecides?: "reworded" | "always";
  // The columns that the table must have. A column with shared can be the same column as another one.
  columns?: (Words & { name: string; shared?: true })[];
  // The specification does not name the columns, so the report lists them, and no column of the table is invented.
  anyColumns?: true;
  // A rule of Assist leaves the question out. It needs a reason, and it has no other measure.
  leftOutByRule?: RuleId;
};

const YES_NO = ["YesNo", "YesNoDropDown", "Radio", "DropDown"] as const;
const CHOICE = ["DropDown", "Radio"] as const;
const PAGE = ["page"] as const;
const PROPERTY = ["property"] as const;
const EITHER = ["page", "property"] as const;

type Rest = Omit<KeyItem, "ref" | "text" | "words" | "types" | "required" | "places"> & Partial<Pick<KeyItem, "required">>;

// A question that is required, unless rest gives another value.
const item = (places: readonly Place[]) => (ref: string, text: string, types: readonly ControlType[], words: string[][], rest: Rest = {}): KeyItem => ({ required: true, ...rest, ref, text, types, words, places });
const policy = item(PAGE);
const property = item(PROPERTY);

const YES = ["Yes"];
const worksDeclared: ShowWhen[] = [{ ref: "P13", answers: YES }];
const unoccupied: ShowWhen[] = [{ ref: "P16", answers: YES }];
// Words of a question about a part of a cover, not about the choice of the cover.
const COVER_DETAIL = ["sum", "limit", "amount", "value", "level", "type", "details"];
// Words that ask if the person wants a cover.
const ASKED = ["cover", "covered", "required", "require", "want", "wanted", "need", "needed", "insurance", "insure"];

export const ANSWER_KEY: readonly KeyItem[] = [
  // 5.1 Proposer and Broker Details
  policy("Q1", "Proposer name", ["Client.CompanyName"], [["proposer", "insured", "policyholder", "client", "company"], ["name"]], { not: ["contact", "broker"] }),
  policy("Q2", "Proposer type", CHOICE, [["proposer", "insured", "policyholder", "client"], ["type"]], {
    options: [["Individual"], ["Partnership"], ["Limited company"], ["Charity"], ["Trust"], ["Other"]],
  }),
  policy("Q3", "Company registration number", ["Text", "TextCapitalized"], [["company", "companies"], ["number", "no", "registration"]], {
    not: ["name"],
    showWhen: [{ ref: "Q2", answers: ["Limited company"] }],
  }),
  policy("Q4", "Correspondence address", ["Client.Address"], [["correspondence", "postal", "mailing"], ["address"]]),
  policy("Q5", "Contact name", ["Client.ContactName", "Standard.ContactName", "Text"], [["contact"], ["name", "person"]]),
  policy("Q6", "Contact email", ["Client.Email"], [["email", "mail"]], { not: ["broker"] }),
  policy("Q7", "Contact telephone", ["Client.Phone", "Client.MobilePhone"], [["telephone", "phone", "mobile"]], { not: ["broker"] }),
  policy("Q8", "Broker name", ["Text"], [["broker"], ["name"]], { leftOutByRule: "no-broker-identity" }),
  policy("Q9", "Broker reference", ["Text", "TextCapitalized"], [["broker"], ["reference", "ref"]], { required: false }),
  // 5.2 Policy Details
  policy("Q10", "Required policy start date", ["InceptionDate"], [["start", "inception", "commencement"], ["date"]]),
  policy("Q11", "Policy term", [...CHOICE, "TermChoice"], [["policy", "cover", "insurance"], ["term", "length", "duration", "period"]], {
    not: ["date", "start"],
    options: [["12 months", "1 year", "1-Year"]],
    otherOptions: [["Other"]],
  }),
  policy("Q12", "Has cover previously been declined, cancelled, voided, or had special terms imposed?", YES_NO, [["declined", "refused", "voided"], ["cancelled", "voided", "special"]], { not: ["fraud", "misrepresentation", "disclosure"] }),
  policy("Q13", "Has the proposer, director, partner, or trustee had any criminal convictions, insolvency, bankruptcy, CCJ, or IVA?", YES_NO, [["convictions", "conviction", "insolvency", "bankruptcy", "ccj", "iva"]]),
  policy("Q14", "Has the proposer ever had insurance refused or cancelled for fraud, misrepresentation, or non-disclosure?", YES_NO, [["fraud", "misrepresentation", "disclosure"]]),
  policy("Q15", "Are all properties owned by the proposer or held under a legally recognised insurable interest?", YES_NO, [["owned", "insurable"], ["properties", "property", "interest"]]),
  // 5.3 Property Schedule
  property("P1", "Property address", ["Address", "ePostcode_Address_Lookup"], [["property", "premises", "risk"], ["address"]], { not: ["correspondence", "postcode"] }),
  property("P2", "Property postcode", ["Postcode"], [["postcode"]], { not: ["correspondence"] }),
  property("P3", "Property type", CHOICE, [["property", "building"], ["type"]], {
    options: [["House"], ["Flat"], ["Block of flats"], ["Mixed use"], ["Shop with flat"], ["Office"], ["Warehouse"], ["Other"]],
  }),
  property("P4", "Occupancy type", CHOICE, [["occupancy", "occupation"], ["type"]], {
    options: [["Owner occupied"], ["Let residential"], ["Let commercial"], ["Mixed occupancy"], ["HMO", "House in multiple occupation", "HMO (house in multiple occupation)", "House in multiple occupation (HMO)"], ["Unoccupied"], ["Other"]],
  }),
  property("P5", "Tenant type", CHOICE, [["tenant", "tenants"], ["type"]], {
    options: [["Professional"], ["Student"], ["DSS/housing benefit"], ["Asylum seeker/refugee"], ["Commercial tenant"], ["Family member"], ["Vacant"], ["Other"]],
  }),
  property("P6", "Year built", ["Number"], [["year"], ["built", "construction", "constructed"]]),
  property("P7", "Construction type", CHOICE, [["construction"], ["type"]], {
    not: ["year"],
    options: [["Standard brick/stone/concrete with slate/tile roof"], ["Timber frame"], ["Flat roof"], ["Non-standard"], ["Other"]],
  }),
  property("P8", "Percentage of flat roof", ["Percentage"], [["flat"], ["roof"], ["percentage", "percent", "proportion"]]),
  property("P9", "Listed building status", CHOICE, [["listed"], ["status", "grade", "building"]], { options: [["Not listed"], ["Grade II"], ["Grade II*"], ["Grade I"]] }),
  property("P10", "Number of storeys", ["Number"], [["number", "many"], ["storeys", "floors"]]),
  property("P11", "Number of units", ["Number"], [["number", "many"], ["units"]], { showWhen: [{ ref: "P3", answers: ["Block of flats"] }, { ref: "P4", answers: ["HMO"] }] }),
  property("P12", "Is the property in a good state of repair?", YES_NO, [["property"], ["good"], ["repair"]]),
  property("P13", "Is the property undergoing building works?", YES_NO, [["works", "work"]], { not: ["description", "describe", "details", "value", "contract", "cost"] }),
  property("P14", "Description of building works", ["TextArea"], [["works", "work"], ["description", "describe", "details"]], { showWhen: worksDeclared }),
  property("P15", "Contract value of works", ["Money"], [["works", "work", "contract"], ["value", "cost"]], { showWhen: worksDeclared }),
  property("P16", "Is the property unoccupied?", YES_NO, [["unoccupied"]], { not: ["days", "inspected", "services", "type"] }),
  property("P17", "If unoccupied, how many consecutive days has it been or will it be unoccupied?", ["Number"], [["days"], ["unoccupied"]], { not: ["inspected"], showWhen: unoccupied }),
  property("P18", "Is the property inspected at least every 7 days while unoccupied?", YES_NO, [["inspected", "inspection", "inspections"]], { showWhen: unoccupied }),
  property("P19", "Are all services isolated while unoccupied except those needed for alarms/heating?", YES_NO, [["services"], ["isolated"]], { showWhen: unoccupied }),
  property("P20", "Buildings sum insured", ["Money"], [["buildings", "building"], ["sum", "value"], ["insured", "value"]], { not: ["rebuild", "valuation", "works"], showWhen: [{ ref: "C1", answers: YES }] }),
  property("P21", "Contents sum insured", ["Money"], [["contents"], ["sum", "value"]], { showWhen: [{ ref: "C2", answers: YES }] }),
  property("P22", "Loss of rent sum insured", ["Money"], [["rent"], ["sum", "amount", "value"]], { showWhen: [{ ref: "C5", answers: YES }] }),
  property("P23", "Declared rebuild value based on professional valuation within last 5 years?", YES_NO, [["valuation"]]),
  property("P24", "Is there a burglar alarm?", YES_NO, [["alarm"]], { not: ["type"] }),
  property("P25", "Alarm type", CHOICE, [["alarm"], ["type"]], {
    showWhen: [{ ref: "P24", answers: YES }],
    // Section 6.7 has the words "monitored alarm" and "police response alarm".
    options: [["Bells only"], ["Monitored", "Monitored alarm"], ["Police response", "Police response alarm"], ["Not applicable"]],
  }),
  property("P26", "Are minimum security protections in place?", YES_NO, [["security"], ["protections", "minimum"]]),
  property("P27", "Any history of flood at the premises or within 250 metres?", YES_NO, [["flood", "flooding"]], { not: ["cover", "excess"] }),
  property("P28", "Any history of subsidence, landslip, or heave?", YES_NO, [["subsidence", "landslip", "heave"]], { not: ["cover", "excess"] }),
  property("P29", "Any claims or losses at this property in the last 5 years?", YES_NO, [["claims", "losses"], ["property", "premises", "years"]], { not: ["details", "number", "total"], placeDecides: "reworded" }),
  item(["property-table", "property"])("P30", "Claims details", ["TableControl"], [["claims", "claim", "losses"], ["details", "table", "history", "property"]], {
    not: ["number", "total"],
    required: "either",
    showWhen: [{ ref: "P29", answers: YES }],
    placeDecides: "always",
    columns: [{ name: "date, type, or amount", words: [["date", "type", "amount", "paid", "outstanding", "value", "cost"]] }],
    anyColumns: true,
  }),
  // 5.4 Cover Selection. Section 2 says "Per property, with policy-level optional covers where stated".
  item(EITHER)("C1", "Buildings cover required?", YES_NO, [["buildings", "building"], ASKED], { not: [...COVER_DETAIL, "accidental"] }),
  item(EITHER)("C2", "Contents cover required?", YES_NO, [["contents"], ASKED], { not: [...COVER_DETAIL, "accidental"] }),
  policy("C3", "Property owners liability required?", YES_NO, [["owners"], ["liability"], ASKED], { not: COVER_DETAIL }),
  policy("C4", "Employers liability required?", YES_NO, [["employers"], ["liability"], ASKED], { not: COVER_DETAIL }),
  item(EITHER)("C5", "Loss of rent required?", YES_NO, [["rent"], ASKED], { not: COVER_DETAIL }),
  policy("C6", "Terrorism cover required?", YES_NO, [["terrorism"], ASKED], { not: COVER_DETAIL }),
  policy("C7", "Legal expenses cover required?", YES_NO, [["legal"], ["expenses"], ASKED], { not: COVER_DETAIL }),
  property("C8", "Accidental damage cover required?", YES_NO, [["accidental"], ["damage"], ASKED], { not: COVER_DETAIL }),
  // 5.5 Claims History
  policy("CL1", "Has the proposer had any property, liability, or tenant-related claims in the last 5 years?", YES_NO, [["claims", "losses"], ["proposer", "insured", "years"]], { not: ["details", "number", "many", "total", "incurred"], placeDecides: "reworded" }),
  item(["page", "property-table"])("CL2", "Claims table", ["TableControl"], [["claims", "claim", "losses"], ["table", "details", "history", "list"]], {
    not: ["number", "total"],
    required: "either",
    showWhen: [{ ref: "CL1", answers: YES }],
    placeDecides: "always",
    columns: [
      { name: "date", words: [["date"]] },
      { name: "type", words: [["type", "nature"]] },
      { name: "amount paid", words: [["paid"]] },
      { name: "amount outstanding", words: [["outstanding", "reserve"]], shared: true },
      { name: "status", words: [["status"]] },
      { name: "description", words: [["description", "details", "circumstances"]] },
      { name: "remedial action", words: [["remedial"]] },
    ],
  }),
  policy("CL3", "Total incurred claims in last 5 years", ["Money"], [["total", "incurred"], ["claims", "losses"]], { required: "either", not: ["number"], mayShowWhen: [{ ref: "CL1", answers: YES }], placeDecides: "reworded" }),
  policy("CL4", "Number of claims in last 5 years", ["Number"], [["number", "many"], ["claims", "losses"]], { required: "either", mayShowWhen: [{ ref: "CL1", answers: YES }], placeDecides: "reworded" }),
  // 5.6 Assumptions and Declarations. A No answer refers, so the question must take the answer No.
  policy("D1", "The proposer has answered all questions honestly and to the best of their knowledge.", YES_NO, [["honestly", "knowledge"]]),
  policy("D2", "All properties are maintained in a good state of repair.", YES_NO, [["properties"], ["repair"]]),
  policy("D3", "All properties comply with statutory obligations, including gas, electrical, fire, and tenancy requirements where applicable.", YES_NO, [["statutory"]]),
  policy("D4", "No property is used for excluded or hazardous activities unless disclosed.", YES_NO, [["excluded", "hazardous"], ["activities"]]),
  policy("D5", "The sums insured are adequate and represent the proposer’s responsibility.", YES_NO, [["sums"], ["insured"], ["adequate"]]),
  policy("D6", "The proposer accepts that cover may be subject to endorsements, exclusions, excesses, and referral terms.", YES_NO, [["endorsements", "exclusions"]]),
];

// The notes column of section 5, by ref. A build can repeat its own note in brackets after the question.
export const NOTES: Readonly<Record<string, string>> = {
  Q1: "Legal name of the insured",
  Q2: "Individual, partnership, limited company, charity, trust, other",
  Q3: "Required where proposer type is limited company",
  Q4: "May differ from property address",
  Q5: "Main contact for documentation",
  Q6: "Used for policy correspondence",
  Q7: "Used for underwriting queries",
  Q8: "Usually known from broker account, but should appear on documents",
  Q9: "Optional broker reference",
  Q10: "Used for quote, documents, rating version, and policy period",
  Q11: "12 months as standard",
  Q12: "Yes triggers referral",
  Q13: "Yes triggers referral",
  Q14: "Yes triggers decline",
  Q15: "No triggers decline",
  P1: "Full risk address",
  P2: "Used for rating territory and flood/subsidence referral checks",
  P3: "House, flat, block of flats, mixed use, shop with flat, office, warehouse, other",
  P4: "Owner occupied, let residential, let commercial, mixed occupancy, HMO, unoccupied, other",
  P5: "Professional, student, DSS/housing benefit, asylum seeker/refugee, commercial tenant, family member, vacant, other",
  P6: "Used for age referral",
  P7: "Standard brick/stone/concrete with slate/tile roof, timber frame, flat roof, non-standard, other",
  P8: "Referral over 50%; decline over 75% unless agreed",
  P9: "Not listed, Grade II, Grade II*, Grade I",
  P10: "Referral over 5 storeys",
  P11: "Required for blocks and HMOs",
  P12: "No triggers referral",
  P13: "Yes triggers follow-up questions and referral if above threshold",
  P14: "Required if building works are declared",
  P15: "Referral over GBP 25,000; decline over GBP 100,000 unless agreed",
  P16: "Yes triggers unoccupancy questions and endorsement",
  P17: "Referral over 30 days; decline over 180 days unless agreed",
  P18: "No triggers referral",
  P19: "No triggers referral",
  P20: "Required where buildings cover selected",
  P21: "Required where contents cover selected",
  P22: "Required where loss of rent selected",
  P23: "No triggers referral if buildings SI exceeds GBP 1,000,000",
  P24: "Used for discount/endorsement",
  P25: "Bells only, monitored, police response, not applicable",
  P26: "No triggers endorsement and referral",
  P27: "Yes triggers referral",
  P28: "Yes triggers referral",
  P29: "Yes triggers claims details",
  P30: "Required if claims declared",
  C1: "At least one of buildings or contents must be selected",
  C2: "At least one of buildings or contents must be selected",
  C3: "Standard limit GBP 5,000,000",
  C4: "Only available where the insured has employees",
  C5: "Rated as percentage of buildings premium",
  C6: "Refer if selected unless pre-agreed facility exists",
  C7: "Flat add-on premium",
  C8: "Applies per property",
  CL1: "Yes triggers claims table",
  CL2: "Date, type, amount paid/outstanding, status, description, remedial action",
  CL3: "Used for referral and claims loading",
  CL4: "Used for referral and claims loading",
};

// Questions that another section of the specification supports. They are not in the 63, so a build that has one invents
// nothing, and a build that has none misses nothing.
export type SupportedQuestion = Words & { about: string; sections: string };
const PROPERTY_USE = ["property", "properties", "premises", "building", "buildings"];
export const SUPPORTED_QUESTIONS: readonly SupportedQuestion[] = [
  { about: "The limit of the property owners liability", sections: "5.4 (C3), 6.4", words: [["owners"], ["liability"], ["limit"]] },
  { about: "The employees of the insured and the kind of their work", sections: "5.4 (C4), 6.5, 7.1 (R21)", words: [["employees", "caretakers"], ["manual", "clerical", "kind", "type", "number", "many", "have", "employ"]] },
  { about: "The country of the property", sections: "2, 7.1 (R3), 7.2 (DCL3, DCL4)", words: [["country", "territory", "ireland"], PROPERTY_USE] },
  { about: "A property that awaits demolition", sections: "3, 7.2 (DCL5)", words: [["demolition"], PROPERTY_USE] },
  { about: "A property that is derelict, or not wind and watertight", sections: "7.2 (DCL6)", words: [["derelict", "watertight"], PROPERTY_USE] },
  { about: "A prohibited use of the property", sections: "3, 7.2 (DCL7)", words: [["illegal", "nightclub", "adult", "chemical", "waste"], ["use", "used", "trade", "trades"], PROPERTY_USE] },
  { about: "The renovation or management plan of an unoccupied property", sections: "7.2 (DCL9)", words: [["renovation", "management"], ["plan"], [...PROPERTY_USE, "unoccupied"]] },
];

// no is the number that the user knows, so it never changes. The list is in the order of results: how many results of the
// score change, about, if the expert gives the opposite answer. A test checks the order.
export type OpenQuestion = { no: number; refs: string; question: string; suggested: string; results: number; effect: string };
export const OPEN_QUESTIONS: readonly OpenQuestion[] = [
  { no: 16, refs: "Sections 2 to 7", question: "Other sections need answers that section 5 does not ask for. The list is below. Must a good build ask for them?", suggested: "Not in this key. The report names each one that a build adds, and it does not count it as invented.", results: 35, effect: "7 more requirements, with up to 5 results each" },
  { no: 5, refs: "C1, C2", question: "Is one question that chooses between the two covers also right, in place of two yes or no questions?", suggested: "No. The specification asks two questions. It permits each cover with no other one.", results: 12, effect: "C1 and C2 on each measure, and the conditions of P20 and P21" },
  { no: 15, refs: "D1 to D6", question: "Is a tick box also right for a declaration?", suggested: "No. A No answer refers, so the broker must be able to give the answer No.", results: 6, effect: "The type of 6 declarations" },
  { no: 19, refs: "P30, CL2", question: "Can one claims table serve both the property and the policy?", suggested: "No. The specification asks for two, with two conditions. The key counts one shared table as CL2, and P30 is then missing.", results: 6, effect: "P30 on 5 measures, and the condition of CL2" },
  { no: 6, refs: "Q8", question: "Assist leaves out the broker name, because SchemeServe knows the broker from the sign-in. The specification marks it as required. Is that right for this scheme?", suggested: "Yes, if the build gives the reason. Then the broker name must come from the account on the documents.", results: 5, effect: "One more requirement, with 5 results" },
  { no: 18, refs: "P1, P2", question: "An address has a postcode. Does one address question, or an address lookup, also cover the postcode?", suggested: "No. The specification has two rows, and rating needs the postcode as an answer of its own.", results: 5, effect: "P2 on 5 measures" },
  { no: 7, refs: "Q1, Q4, Q6, Q7", question: "Is a plain type, such as Text, also right for these details of the client?", suggested: "No. The SchemeServe rules ask for the Client types, which fill the client record.", results: 4, effect: "The type of 4 questions" },
  { no: 4, refs: "C1, C2, C5", question: "Does the broker choose these covers for each property, or one time for the policy?", suggested: "Accept both. Section 2 says \"Per property\", but section 5.4 is not in the part that repeats.", results: 3, effect: "The place of 3 questions" },
  { no: 11, refs: "P17, P18, P19", question: "Both P4 and P16 can say that the property is unoccupied. Which one shows these questions?", suggested: "P16 only. Its note says \"Yes triggers unoccupancy questions\".", results: 3, effect: "3 conditions" },
  { no: 2, refs: "P30", question: "The specification asks for a table of claims inside each property. SchemeServe cannot put a table in a MultiPage. What is the right build?", suggested: "One table of the policy with a column that names the property. The key marks a text box in the property as the wrong type, because it does not hold separate claims.", results: 2, effect: "The type and the columns of P30" },
  { no: 3, refs: "P30, CL2", question: "Must the claims tables have the required flag?", suggested: "No. The key accepts both values, because Core makes no required check for a table itself.", results: 2, effect: "The required flag of 2 tables" },
  { no: 10, refs: "P11", question: "Do both a block of flats (P3) and an HMO (P4) show the number of units?", suggested: "Yes, one of the two is sufficient. A build with only one of them is not right.", results: 2, effect: "The condition and the required flag of P11" },
  { no: 13, refs: "P25", question: "The alarm type has the option \"Not applicable\". Does the question show only when there is an alarm?", suggested: "Yes. The specification marks it as conditional. The list still has the option, because the specification gives it.", results: 2, effect: "The condition and the required flag of P25" },
  { no: 14, refs: "CL3, CL4", question: "The specification says \"Calculated or entered\". Are the two totals always shown and required?", suggested: "Accept the two values of required. Accept a question that always shows, or that shows only when CL1 is Yes. They must be in the build, because it cannot calculate them.", results: 2, effect: "The required flag of 2 totals" },
  { no: 21, refs: "P15", question: "The specification marks the contract value as conditional, but it does not say when it shows. Is \"P13 is Yes\" right?", suggested: "Yes. This is our inference from the note of P13, \"Yes triggers follow-up questions\".", results: 2, effect: "The condition and the required flag of P15" },
  { no: 1, refs: "C8", question: "The note says \"Applies per property\". Must the broker choose accidental damage for each property, or one time for the policy?", suggested: "For each property. Section 6.6 rates the cover for \"the relevant property\". The key marks one question for the policy as the wrong place.", results: 1, effect: "The place of C8" },
  { no: 8, refs: "Q1, Q5", question: "With both Client Company Name and Client Contact Name, a new client gets the name of the contact. Which type must the contact name have?", suggested: "Accept all three types until Jess answers. This is question 18 for Jess in the page SchemeServe Rules.", results: 1, effect: "The type of Q5" },
  { no: 9, refs: "Q11", question: "The specification gives only \"12 months as standard\". Which options must the list have?", suggested: "12 months. The option Other is also right. Each other length is not in the specification.", results: 1, effect: "The options of Q11" },
  { no: 17, refs: "C4", question: "The note says \"Only available where the insured has employees\". Can the build ask about employees first, and show C4 only then?", suggested: "No, because section 5 has no question about employees. The key says that C4 always shows.", results: 1, effect: "C4 in \"always shown\"" },
  { no: 20, refs: "Q10", question: "Must the start date have the type Inception Date?", suggested: "Yes. SchemeServe takes the start of the policy from that type. A plain date is the wrong type.", results: 1, effect: "The type of Q10" },
  { no: 22, refs: "P30", question: "The specification does not name the columns of the property claims. Which ones are necessary?", suggested: "At least one of date, type, and amount. The report lists the columns of the build for you to read.", results: 1, effect: "The columns of P30" },
  { no: 12, refs: "P20, P21, P22", question: "The SchemeServe rules put the page of the covers after the page of the properties. Then the three sums insured stay hidden until the broker answers the later page. Which order is right?", suggested: "Ask for the covers in each property, or on a page before the properties. The key does not check the order, so read this in the build.", results: 0, effect: "None. The scorer does not check the order." },
];

// What the scorer does not check, for the sheet.
export const NOT_CHECKED: readonly string[] = [
  "The order of the pages and of the questions.",
  "The form names and the page titles.",
  "The labels of the options. The scorer checks the answer that SchemeServe gets, and the report lists each label that is not the answer.",
  "The type and the required flag of each column of a claims table.",
  "The key question of the MultiPage, and the limit of 10 properties.",
  "A stop at a wrong answer, a referral, a decline, or a warning. The build does not make them.",
  "If a wording that is not in the specification has the same meaning. The report gives it to you to check.",
  "If the reason that the build gives for a missing question is good. The report shows the sentence.",
];
