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

// Each word group holds words with the same use. A text matches when it has a word of each group and no word of not.
export type Words = { words: string[][]; not?: string[] };

// Each option is a list of accepted spellings. The first one is the spelling of the specification.
export type KeyOption = string[];

export type KeyItem = Words & {
  ref: string;
  text: string;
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
  // A column with shared can be the same column as another one.
  columns?: (Words & { name: string; shared?: true })[];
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
const COVER_DETAIL = ["sum", "limit", "basis", "amount", "value", "level", "type", "details", "notes"];

export const ANSWER_KEY: readonly KeyItem[] = [
  // 5.1 Proposer and Broker Details
  policy("Q1", "Proposer name", ["Client.CompanyName"], [["proposer", "insured", "policyholder", "client", "company"], ["name"]], { not: ["contact", "broker"] }),
  policy("Q2", "Proposer type", CHOICE, [["proposer", "insured", "policyholder", "client"], ["type"]], {
    options: [["Individual"], ["Partnership"], ["Limited company"], ["Charity"], ["Trust"], ["Other"]],
  }),
  policy("Q3", "Company registration number", ["Text", "TextCapitalized"], [["company"], ["registration", "registered"], ["number", "no"]], { showWhen: [{ ref: "Q2", answers: ["Limited company"] }] }),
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
  }),
  // 5.4 Cover Selection. Section 2 says "Per property, with policy-level optional covers where stated".
  item(EITHER)("C1", "Buildings cover required?", YES_NO, [["buildings", "building"], ["cover", "required"]], { not: [...COVER_DETAIL, "accidental"] }),
  item(EITHER)("C2", "Contents cover required?", YES_NO, [["contents"], ["cover", "required"]], { not: [...COVER_DETAIL, "accidental"] }),
  policy("C3", "Property owners liability required?", YES_NO, [["owners"], ["liability"]], { not: COVER_DETAIL }),
  policy("C4", "Employers liability required?", YES_NO, [["employers"], ["liability"]], { not: COVER_DETAIL }),
  item(EITHER)("C5", "Loss of rent required?", YES_NO, [["rent"], ["cover", "required"]], { not: COVER_DETAIL }),
  policy("C6", "Terrorism cover required?", YES_NO, [["terrorism"], ["cover", "required"]], { not: COVER_DETAIL }),
  policy("C7", "Legal expenses cover required?", YES_NO, [["legal"], ["expenses"], ["cover", "required"]], { not: COVER_DETAIL }),
  property("C8", "Accidental damage cover required?", YES_NO, [["accidental"], ["damage"], ["cover", "required"]], { not: COVER_DETAIL }),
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

// Questions that another section of the specification supports. They are not in the 63, so a build that has one invents
// nothing, and a build that has none misses nothing.
export type SupportedQuestion = Words & { about: string; sections: string };
export const SUPPORTED_QUESTIONS: readonly SupportedQuestion[] = [
  { about: "The limit of the property owners liability", sections: "5.4 (C3), 6.4", words: [["liability"], ["limit"]] },
  { about: "The employees of the insured and the kind of their work", sections: "5.4 (C4), 6.5, 7.1 (R21)", words: [["employees", "employers", "staff"]] },
  { about: "The country of the property", sections: "2, 7.1 (R3), 7.2 (DCL3, DCL4)", words: [["country", "territory", "northern"]] },
  { about: "A property that awaits demolition", sections: "3, 7.2 (DCL5)", words: [["demolition"]] },
  { about: "A property that is derelict, or not wind and watertight", sections: "7.2 (DCL6)", words: [["derelict", "watertight"]] },
  { about: "A prohibited use of the property", sections: "3, 7.2 (DCL7)", words: [["illegal", "nightclub", "prohibited", "chemical"]] },
  { about: "The renovation or management plan of an unoccupied property", sections: "7.2 (DCL9)", words: [["plan"], ["renovation", "management"]] },
];

export type OpenQuestion = { refs: string; question: string; suggested: string };
export const OPEN_QUESTIONS: readonly OpenQuestion[] = [
  { refs: "C8", question: "The note says \"Applies per property\". Must the broker choose accidental damage for each property, or one time for the policy?", suggested: "For each property. Section 6.6 rates the cover for \"the relevant property\". The key marks one question for the policy as the wrong place." },
  { refs: "P30", question: "The specification asks for a table of claims inside each property. SchemeServe cannot put a table in a MultiPage. What is the right build?", suggested: "One table of the policy with a column that names the property. The key marks a text box in the property as the wrong type, because it does not hold separate claims." },
  { refs: "P30, CL2", question: "Must the claims tables have the required flag?", suggested: "No. The key accepts both values, because Core makes no required check for a table itself." },
  { refs: "C1, C2, C5", question: "Does the broker choose these covers for each property, or one time for the policy?", suggested: "Accept both. Section 2 says \"Per property\", but section 5.4 is not in the part that repeats." },
  { refs: "C1, C2", question: "Is one list with \"Buildings only\" and \"Buildings and contents\" also right?", suggested: "No. The specification asks two questions, and it permits contents with no buildings." },
  { refs: "Q8", question: "Assist leaves out the broker name, because SchemeServe knows the broker from the sign-in. The specification marks it as required. Is that right for this scheme?", suggested: "Yes, if the build gives the reason. Then the broker name must come from the account on the documents." },
  { refs: "Q1, Q4, Q6, Q7", question: "Is a plain type, such as Text, also right for these details of the client?", suggested: "No. The SchemeServe rules ask for the Client types, which fill the client record." },
  { refs: "Q1, Q5", question: "With both Client Company Name and Client Contact Name, a new client gets the name of the contact. Which type must the contact name have?", suggested: "Accept all three types until Jess answers. This is question 18 for Jess in the page SchemeServe Rules." },
  { refs: "Q11", question: "The specification gives only \"12 months as standard\". Which options must the list have?", suggested: "12 months. The option Other is also right. Each other length is not in the specification." },
  { refs: "P11", question: "Do both a block of flats (P3) and an HMO (P4) show the number of units?", suggested: "Yes, one of the two is sufficient. A build with only one of them is not right." },
  { refs: "P17, P18, P19", question: "Both P4 and P16 can say that the property is unoccupied. Which one shows these questions?", suggested: "P16 only. Its note says \"Yes triggers unoccupancy questions\"." },
  { refs: "P20, P21, P22", question: "The SchemeServe rules put the page of the covers after the page of the properties. Then the three sums insured stay hidden until the broker answers the later page. Which order is right?", suggested: "Ask for the covers in each property, or on a page before the properties. The key does not check the order, so read this in the build." },
  { refs: "P25", question: "The alarm type has the option \"Not applicable\". Does the question show only when there is an alarm?", suggested: "Yes. The specification marks it as conditional. The list still has the option, because the specification gives it." },
  { refs: "CL3, CL4", question: "The specification says \"Calculated or entered\". Are the two totals always shown and required?", suggested: "Accept the two values of required. Accept a question that always shows, or that shows only when CL1 is Yes. They must be in the build, because it cannot calculate them." },
  { refs: "D1 to D6", question: "Is a tick box also right for a declaration?", suggested: "No. A No answer refers, so the broker must be able to give the answer No." },
  { refs: "Sections 2 to 7", question: "Other sections need answers that section 5 does not ask for. The list is below. Must a good build ask for them?", suggested: "Not in this key. The report names each one that a build adds, and it does not count it as invented." },
];
