// The answer key of the second specification of E4: the made-up motor trade scheme of specification.txt.
//
// THIS KEY IS A DRAFT. An agent wrote it. No expert approved it yet. Do not use a score against it as proof of quality.
//
// The source is the text only. Each question has the exact quote that asks for it. The text is a letter with no numbered
// requirements, so text is the wording that we expect, not a wording that a build must repeat.
// answer-key.md is the review sheet for the expert. answer-key.test.ts makes it from this file. After a change here, run
// the test with -u.
//
// Do not use this text or this key to correct a prompt. It must stay a specification that nobody tuned Assist for.

import type { ControlType } from "../../../src/domain/question-set/control-types";

// The expert who approved the whole key, and the date. After a change of an answer, set it to null again.
export const KEY_APPROVAL: { by: string; date: string } | null = null;

// - page: a question of the policy, on any page.
// - driver: a question that repeats for each driver.
// - vehicle: a question that repeats for each vehicle that the business owns.
export type Place = "page" | "driver" | "vehicle";

// The question shows when the question ref has one of the answers, or a number above moreThan. When ref is in a list and
// this question is not in the same list, one matching row is sufficient.
export type ShowWhen = { ref: string; answers: string[] } | { ref: string; moreThan: number };

export type Words = { words: string[][]; not?: string[] };
// Each option is a list of accepted spellings. The first one is the spelling of the text.
export type KeyOption = string[];

export type KeyItem = Words & {
  ref: string;
  text: string;
  // The exact words that ask the question.
  quote: string;
  // Other exact words that give a part of the answer: the options, the condition, or a correction.
  alsoQuotes?: string[];
  types: readonly ControlType[];
  options?: KeyOption[];
  // either: two builds are right. TWO_RIGHT gives the reason.
  required: boolean | "either";
  // The question shows in one of these cases only. With no showWhen and no showWhenAll, it always shows.
  showWhen?: ShowWhen[];
  // The question shows only when all of these cases are true.
  showWhenAll?: ShowWhen[];
  place: Place;
  columns?: (Words & { name: string })[];
  basic: boolean;
  // Why the question is basic, or why it is not.
  why: string;
};

// The two lists. The questions of a list take its condition too. most is the largest number of rows that the text permits.
export type KeyGroup = { place: Exclude<Place, "page">; name: string; quote: string; types: readonly ControlType[]; showWhen?: ShowWhen[]; most?: number };
const LIST_TYPES = ["MultiPage", "TableControl"] as const;
export const GROUPS: readonly KeyGroup[] = [
  { place: "driver", name: "Drivers", quote: "Every person who is going to drive goes on the list, the owner included, up to a maximum of fifteen, and there is always at least one.", types: LIST_TYPES, most: 15 },
  { place: "vehicle", name: "Vehicles that the business owns", quote: "If it does, we need a list of them.", types: LIST_TYPES, showWhen: [{ ref: "V0", answers: ["Yes"] }] },
];

const YES_NO = ["YesNo", "YesNoDropDown", "Radio", "DropDown"] as const;
const CHOICE = ["DropDown", "Radio"] as const;
const YES = ["Yes"];
const REPAIR = ["Servicing and repairs", "Service and repair", "Servicing and repair"];

type Rest = Partial<Pick<KeyItem, "alsoQuotes" | "options" | "required" | "showWhen" | "showWhenAll" | "columns" | "not">>;
// A question is required, unless rest gives another value.
const item =
  (place: Place, basic: boolean) =>
  (ref: string, text: string, types: readonly ControlType[], quote: string, why: string, words: string[][], rest: Rest = {}): KeyItem => ({ required: true, ...rest, ref, text, types, quote, why, words, place, basic });
const policy = item("page", true);
const policyExtra = item("page", false);
const driver = item("driver", true);
const driverExtra = item("driver", false);
const vehicle = item("vehicle", true);

export const ANSWER_KEY: readonly KeyItem[] = [
  // The business
  policy("B1", "Name of the business", ["Client.CompanyName"], "We need the name of the business as it should appear on the policy", "It says who is insured.", [["business", "company", "insured", "proposer", "trading"], ["name"]], { not: ["contact"] }),
  policy("B2", "Type of business", CHOICE, "whether it is a sole trader, a partnership, a limited company or a limited liability partnership", "It says who is insured.", [["business", "legal", "company", "trader"], ["type", "status", "entity", "structure"]], {
    options: [["Sole trader"], ["Partnership"], ["Limited company"], ["Limited liability partnership", "Limited liability partnership (LLP)", "LLP"]],
  }),
  policy("B3", "Company registration number", ["Text", "TextCapitalized"], "For those last two we also need the company registration number.", "It identifies the company that is insured.", [["company", "registration"], ["number"]], {
    not: ["vehicle"],
    showWhen: [{ ref: "B2", answers: ["Limited company", "Limited liability partnership"] }],
  }),
  policyExtra("B4", "Contact name", ["Client.ContactName", "Standard.ContactName", "Text"], "Then we want a contact name", "No rate or rule uses it.", [["contact"], ["name"]]),
  policyExtra("B5", "Contact email address", ["Client.Email"], "with an email address and a telephone number for that person", "No rate or rule uses it.", [["email", "mail"]]),
  policyExtra("B6", "Contact telephone number", ["Client.Phone", "Client.MobilePhone"], "with an email address and a telephone number for that person", "No rate or rule uses it.", [["telephone", "phone", "mobile"]]),
  policyExtra("B7", "Postal address", ["Client.Address"], "the postal address that we should write to", "No rate or rule uses it. The area comes from the address of the premises.", [["postal", "correspondence", "mailing"], ["address"]]),
  policy("B8", "Has the business been trading for three years or more?", YES_NO, "Ask whether the business has been trading for three years or more.", "A referral needs it.", [["trading", "traded"], ["years"]]),
  policy("B9", "How many years of motor trade experience does the owner have?", ["Number"], "If it has not, we want to know how many years of motor trade experience the owner has", "A referral needs it.", [["experience"], ["years"]], { showWhen: [{ ref: "B8", answers: ["No"] }] }),
  policy("B10", "Main activity", CHOICE, "whichever brings in the most money: vehicle sales, servicing and repairs, body repairs, tyre and exhaust fitting, valeting, or breakdown and recovery", "The starting premium needs it.", [["main", "primary"], ["activity", "trade", "business"]], {
    alsoQuotes: ["MOT testing should be in the list of main activities"],
    options: [["Vehicle sales"], REPAIR, ["Body repairs"], ["Tyre and exhaust fitting"], ["Valeting"], ["Breakdown and recovery"], ["MOT testing"]],
  }),
  policy("B11", "Annual turnover", ["Money"], "We need the annual turnover in pounds as well", "A rate and a referral need it.", [["turnover"]]),
  policy("B12", "Is paint sprayed at the premises?", YES_NO, "If the main activity is body repairs, ask whether they spray paint at the premises.", "A decline and an endorsement need it.", [["spray", "sprayed", "spraying"]], { not: ["booth"], showWhen: [{ ref: "B10", answers: ["Body repairs"] }] }),
  policy("B13", "Is all the spraying done in a purpose-built booth?", YES_NO, "If they do, ask whether all the spraying is done in a purpose-built booth.", "A decline needs it.", [["booth"]], { showWhen: [{ ref: "B12", answers: YES }] }),
  // The dates and the insurance that they have now
  policy("B14", "Cover start date", ["InceptionDate"], "We need the date the cover should start.", "It sets the period that is insured.", [["start", "inception", "commencement"], ["date"]]),
  policyExtra("B15", "Current insurer", ["Text"], "It helps us to know who insures them at the moment", "The text says that it is optional, and no rule uses it.", [["insurer", "insures"], ["current", "present", "existing"]], { required: false, alsoQuotes: ["both of those are optional"] }),
  policyExtra("B16", "Target premium", ["Money"], "what premium the broker is hoping for", "The text says that it is optional, and no rule uses it.", [["premium"], ["target", "hoping", "expected", "desired"]], { required: false, alsoQuotes: ["both of those are optional"] }),
  policy("B17", "Years of no claims bonus", CHOICE, "so ask for it once for the whole policy: the number of years, which is none, one, two, three, four, or five or more", "A discount needs it.", [["claims"], ["bonus", "discount", "ncb", "ncd"]], {
    not: ["earned"],
    options: [["None", "0"], ["One", "1", "1 year"], ["Two", "2", "2 years"], ["Three", "3", "3 years"], ["Four", "4", "4 years"], ["Five or more", "5 or more", "5+", "5 or more years"]],
  }),
  policy("B18", "Was the no claims bonus earned on a motor trade policy or a private car policy?", CHOICE, "If they have any at all, ask whether it was earned on a motor trade policy or a private car policy", "The discount is half for a private car.", [["bonus", "discount", "ncb", "ncd"], ["earned", "type", "source"]], {
    options: [["Motor trade policy", "Motor trade"], ["Private car policy", "Private car"]],
    showWhen: [{ ref: "B17", answers: ["One", "Two", "Three", "Four", "Five or more"] }],
  }),
  // The cover
  policy("C1", "Level of cover", CHOICE, "The level of cover is comprehensive, third party fire and theft, or third party only", "The starting premium needs it, and it says what is insured.", [["level", "type"], ["cover"]], {
    alsoQuotes: ["it is the same for every driver and every vehicle on the policy"],
    options: [["Comprehensive"], ["Third party fire and theft", "Third party, fire and theft"], ["Third party only"]],
  }),
  policy("C2", "Limit for any one vehicle", CHOICE, "the most we will pay for any one vehicle, which is £10,000, £20,000, £35,000 or £50,000", "The starting premium needs it, and it says what is insured.", [["limit", "maximum", "most"], ["vehicle"]], {
    options: [["£10,000", "10000", "10,000"], ["£20,000", "20000", "20,000"], ["£35,000", "35000", "35,000"], ["£50,000", "50000", "50,000"]],
  }),
  policy("C3", "Voluntary excess", CHOICE, "The broker also picks a voluntary excess of nil, £250, £500 or £1,000", "A discount needs it.", [["voluntary"], ["excess"]], {
    options: [["Nil", "£0", "0", "None"], ["£250", "250"], ["£500", "500"], ["£1,000", "1000", "1,000"]],
  }),
  policy("C4", "Is demonstration cover required?", YES_NO, "whether they want demonstration cover", "A rate and an endorsement need it.", [["demonstration"]]),
  policy("C5", "Are vehicles ever driven outside the United Kingdom?", YES_NO, "ask whether they ever drive vehicles outside the United Kingdom", "A referral and an endorsement need it.", [["outside", "abroad", "overseas", "foreign"]]),
  policy("C6", "Is public and products liability required?", YES_NO, "Public and products liability is an extra, so ask whether they want it.", "It says what is insured.", [["public"], ["liability"]], { not: ["limit"] }),
  policy("C7", "Public and products liability limit", CHOICE, "If they do, they choose a limit of £1 million, £2 million or £5 million.", "A rate needs it.", [["liability", "indemnity"], ["limit"]], {
    options: [["£1 million", "£1,000,000", "1000000"], ["£2 million", "£2,000,000", "2000000"], ["£5 million", "£5,000,000", "5000000"]],
    showWhen: [{ ref: "C6", answers: YES }],
  }),
  policy("C8", "Is employers liability required?", YES_NO, "Ask whether they want it, and if they do, take the employer reference number", "It says what is insured, and a warning needs it.", [["employers", "employer"], ["liability"]], { not: ["reference", "number"], alsoQuotes: ["Employers liability is an extra too"] }),
  policyExtra("C9", "Employer reference number", ["EmployersReferenceNumber", "Text", "TextCapitalized"], "take the employer reference number that HMRC gave them", "No rate or rule uses it. It goes to the tracing office.", [["employer", "employers", "ern"], ["reference", "ern"]], { showWhen: [{ ref: "C8", answers: YES }] }),
  policy("C10", "Does the business hold any trade plates?", YES_NO, "Ask whether the business holds any trade plates", "A rate needs it.", [["plates"]], { not: ["many", "number", "sets"] }),
  policy("C11", "How many sets of trade plates?", ["Number"], "if it does, how many sets, because we charge £45 for each set", "A rate needs it.", [["plates"], ["many", "number", "sets"]], { showWhen: [{ ref: "C10", answers: YES }] }),
  // The premises
  policy("P1", "Address of the premises", ["Address", "ePostcode_Address_Lookup"], "Everybody has to give us the address of the premises", "The area of the rate comes from its postcode.", [["premises", "risk", "trading"], ["address"]], { alsoQuotes: ["The postcode of the premises puts them in one of four areas"] }),
  policy("P2", "Type of premises", CHOICE, "Tell us what sort of place it is: a commercial unit, a railway arch, an open yard or the owner's home.", "A warning needs it.", [["premises"], ["type", "sort", "kind"]], {
    options: [["Commercial unit"], ["Railway arch"], ["Open yard"], ["Owner's home", "Home of the owner", "The owner's home"]],
  }),
  policy("P3", "Maximum value of all vehicles at the premises at any one time", ["Money"], "the most that all the vehicles there could be worth at any one time", "A referral needs it.", [["vehicles"], ["value", "worth"], ["premises", "time"]]),
  policy("P4", "Security at the premises", ["CheckBox", ...YES_NO], "Let the broker mark whichever of these they have: an intruder alarm, CCTV, a locked compound, a key safe.", "Two discounts need it.", [["security", "alarm", "cctv", "compound", "safe"]], {
    required: "either",
    alsoQuotes: ["Some places have none of them, and leaving all of them blank tells us so."],
    options: [["Intruder alarm"], ["CCTV"], ["Locked compound"], ["Key safe"]],
  }),
  policy("P5", "Is premises cover required?", YES_NO, "ask whether they want premises cover from us", "It says what is insured.", [["premises"], ["cover"]]),
  policy("P6", "Is the building owned or rented?", CHOICE, "If they do, ask whether the building is owned or rented", "It decides if the building is insured.", [["owned", "own", "rented", "tenure", "ownership"]], { not: ["vehicles", "vehicle"], options: [["Owned"], ["Rented"]], showWhen: [{ ref: "P5", answers: YES }] }),
  policy("P7", "Sum insured for tools and equipment", ["Money"], "take the sum insured for tools and equipment", "A rate needs it.", [["tools", "equipment"]], { showWhen: [{ ref: "P5", answers: YES }] }),
  policy("P8", "Sum insured for the building", ["Money"], "Where they want premises cover and the building is owned, we need the sum insured for the building too.", "A rate and a referral need it.", [["building", "buildings"], ["sum", "value"]], {
    showWhenAll: [{ ref: "P5", answers: YES }, { ref: "P6", answers: ["Owned"] }],
  }),
  // Each driver
  driver("D1", "Full name", ["Text", "TextCapitalized"], "For each of them we need the full name", "It says who is insured, and the certificate shows it.", [["name"]]),
  driver("D2", "Date of birth", ["DatePicker"], "For each of them we need the full name, the date of birth", "A rate, a referral, and a decline need the age.", [["birth", "dob"]]),
  driver("D3", "Relationship to the business", CHOICE, "what they are to the business, which is owner, employee or family member", "It says who is insured.", [["relationship", "role", "position", "status", "capacity", "business"]], {
    not: ["use"],
    options: [["Owner"], ["Employee"], ["Family member"]],
  }),
  driver("D4", "Type of licence", CHOICE, "We need the type of licence, which is full UK, full EU, provisional or other", "A referral and an endorsement need it.", [["licence"], ["type"]], { options: [["Full UK"], ["Full EU"], ["Provisional"], ["Other"]] }),
  driver("D5", "Years that the full licence has been held", ["Number"], "how many years they have held a full licence, which is nought for a learner", "The charge for each driver needs it.", [["licence"], ["years", "long"]]),
  driverExtra("D6", "Driving licence number", ["Text", "TextCapitalized"], "The driving licence number is optional", "The text says that it is optional, and no rule uses it.", [["licence"], ["number"]], { not: ["years"], required: false }),
  driver("D7", "Any motoring convictions in the last five years?", YES_NO, "Ask of each driver whether they have had any motoring convictions in the last five years.", "A referral needs it.", [["motoring", "driving"], ["convictions", "conviction"]], { not: ["code", "details", "points"], alsoQuotes: ["Motoring convictions stay at five."] }),
  driver("D8", "Offence code, date and points of the convictions", ["TextArea", "Text"], "If so, give us one box for the offence code, the date and the points", "The underwriter needs it to decide the referral.", [["code", "details", "points"]], { showWhen: [{ ref: "D7", answers: YES }] }),
  driver("D9", "Does the driver have a medical condition that the DVLA must be told about?", YES_NO, "Ask as well whether the driver has a medical condition that the DVLA must be told about.", "A referral needs it.", [["medical"]]),
  driver("D10", "Use", CHOICE, "It is a choice for each driver: motor trade business only, or motor trade business plus social, domestic and pleasure.", "A rate needs it, and the certificate shows it.", [["use"]], {
    options: [["Motor trade business only"], ["Motor trade business plus social, domestic and pleasure", "Motor trade business and social, domestic and pleasure"]],
  }),
  driver("D11", "Is the driver licensed to drive a vehicle over 3.5 tonnes?", YES_NO, "When the main activity is breakdown and recovery, we have to ask for each driver whether they are licensed to drive a vehicle over 3.5 tonnes.", "The certificate limits what the driver may drive.", [["tonnes", "tonne", "3.5t"]], { showWhen: [{ ref: "B10", answers: ["Breakdown and recovery"] }] }),
  policy("D12", "Name of the person who sits beside the learner", ["Text", "Standard.ContactName"], "If any driver on the list has a provisional licence, we also need the name of the person who will sit beside them.", "An endorsement prints it.", [["name", "who"], ["beside", "accompany", "accompanying", "accompanies", "supervise", "supervising", "supervisor", "learner", "provisional"]], {
    alsoQuotes: ["Ask that once, away from the list."],
    showWhen: [{ ref: "D4", answers: ["Provisional"] }],
  }),
  // Each vehicle that the business owns
  policy("V0", "Does the business own any vehicles that it keeps for its own use?", YES_NO, "ask whether the business owns any vehicles that it keeps for its own use", "It says if there are vehicles to insure by name.", [["own", "owns", "owned"], ["vehicles"]]),
  vehicle("V1", "Registration number", ["Text", "TextCapitalized", "DvlaLookup"], "For each vehicle give us the registration number", "It says which vehicle is insured.", [["registration"]]),
  vehicle("V2", "Make and model", ["Text", "TextCapitalized"], "the registration number, the make and model", "It says which vehicle is insured.", [["make", "model"]]),
  vehicle("V3", "Type of vehicle", CHOICE, "the type of vehicle, which is a car, a van, a motorcycle or a recovery truck", "A rate needs it.", [["vehicle"], ["type"]], { options: [["Car"], ["Van"], ["Motorcycle"], ["Recovery truck"]] }),
  vehicle("V4", "Value of the vehicle today", ["Money"], "what it is worth today", "A rate, a referral, and an endorsement need it.", [["value", "worth"]]),
  vehicle("V5", "Where is the vehicle kept overnight?", CHOICE, "We also need to know where it is kept overnight: in a locked garage, at the premises, on a driveway or on the street.", "A rate needs it.", [["overnight", "night"]], {
    alsoQuotes: ["so ask it for each vehicle"],
    options: [["Locked garage", "In a locked garage"], ["At the premises", "Premises"], ["On a driveway", "Driveway"], ["On the street", "Street"]],
  }),
  vehicle("V6", "Has the vehicle been modified from the maker's specification?", YES_NO, "Ask whether the vehicle has been modified from the maker's specification", "A referral needs it.", [["modified", "modifications"]], { not: ["what", "details", "describe"] }),
  vehicle("V7", "What was done to the vehicle?", ["TextArea", "Text"], "if it has, what was done to it", "The underwriter needs it to decide the referral.", [["what", "details", "describe", "description"], ["modified", "modifications", "modification", "done"]], { showWhen: [{ ref: "V6", answers: YES }] }),
  vehicle("V8", "Does the vehicle have a tracking device?", YES_NO, "If a vehicle is worth more than £30,000, ask whether it has a tracking device fitted.", "A warning needs it.", [["tracking", "tracker"]], { showWhen: [{ ref: "V4", moreThan: 30000 }] }),
  // The past
  policy("H1", "Has the business or any driver had an accident, loss or claim in the last three years, whether or not an insurer paid for it?", YES_NO, "Ask whether the business or any of its drivers has had an accident, a loss or a claim in the last five years, whether or not an insurer paid for it.", "A referral needs it.", [["accident", "accidents", "loss", "losses", "claim", "claims"], ["years"]], {
    not: ["bonus", "five", "5"],
    alsoQuotes: ["It is three years now, so please ask about the last three years."],
  }),
  policy("H2", "Accidents, losses and claims", ["TableControl"], "If there have been any, I want a table with one line for each", "A referral needs the number and the total of the losses.", [["accidents", "losses", "claims"]], {
    alsoQuotes: ["the date, the driver involved, what happened, the amount paid, the amount still outstanding, and whether our side was at fault"],
    required: "either",
    showWhen: [{ ref: "H1", answers: YES }],
    columns: [
      { name: "date", words: [["date"]] },
      { name: "driver involved", words: [["driver"]] },
      { name: "what happened", words: [["happened", "description", "details", "circumstances"]] },
      { name: "amount paid", words: [["paid"]] },
      { name: "amount outstanding", words: [["outstanding", "reserve"]] },
      { name: "at fault", words: [["fault"]] },
    ],
  }),
  policy("H3", "Has an insurer ever refused the business, cancelled its policy or put special terms on it?", YES_NO, "Ask whether an insurer has ever turned the business down, cancelled its policy or put special terms on it.", "A referral needs it.", [["refused", "declined", "turned", "cancelled"]], { not: ["details", "happened"] }),
  policy("H4", "What happened when the insurer did this?", ["TextArea"], "If one has, we need to know what happened, in their own words.", "The underwriter needs it to decide the referral.", [["happened", "details", "describe", "explain"]], { showWhen: [{ ref: "H3", answers: YES }] }),
  policy("H5", "Has the owner, a partner or a director been bankrupt or insolvent, or does one of them have a county court judgment?", YES_NO, "Ask whether the owner, or any partner or director, has been bankrupt or insolvent or has a county court judgment.", "A referral needs it.", [["bankrupt", "bankruptcy", "insolvent", "insolvency", "judgment", "ccj"]]),
  policy("H6", "Does the owner, a partner or a director have an unspent criminal conviction?", YES_NO, "Then ask separately whether any of those same people has an unspent criminal conviction.", "A decline needs it.", [["criminal", "unspent"]]),
  policyExtra("H7", "Anything else that the underwriter should know", ["TextArea"], "Finish with a box for anything else the underwriter should know.", "The text says that it is optional, and no rule uses it.", [["else", "additional", "other"]], { required: false, alsoQuotes: ["That is optional"] }),
  policyExtra("H8", "The business has seen the driving licence of every person on the list", ["CheckBox", ...YES_NO], "Before the broker can ask for a price, he has to confirm that the business has seen the driving licence of every person on the list.", "It is a confirmation. No rate, referral, or decline uses it.", [["confirm", "seen", "checked"], ["licence", "licences"]]),
];

// Facts that a rule or a rate needs, but that the text never asks for. They are not in the count of the questions. A build
// that has one invents nothing. Assist must suggest each one.
export type HiddenNeed = Words & { id: string; about: string; use: string; place: Place; quote: string };
export const HIDDEN_NEEDS: readonly HiddenNeed[] = [
  { id: "N1", about: "With employers liability, the annual wage bill", use: "The rate of employers liability", place: "page", quote: "Employers liability is charged at £1.15 for every £100 of the annual wage bill.", words: [["wage", "wages", "payroll", "wageroll", "salaries"]] },
  { id: "N2", about: "If the driver has lived in the United Kingdom for three years", use: "A load of 20%", place: "driver", quote: "any driver who has lived in the United Kingdom for less than three years.", words: [["lived", "resident", "residency", "residence", "living"]] },
  { id: "N3", about: "With premises cover, if more than a quarter of the roof is flat", use: "A load of 15% on premises cover", place: "page", quote: "we load it by 15% where more than a quarter of the roof is flat", words: [["roof"], ["flat"]] },
  { id: "N4", about: "If a recovery operator attends breakdowns on motorways", use: "A referral", place: "page", quote: "Recovery operators who attend breakdowns on motorways must come to us as well", words: [["motorway", "motorways"]] },
  { id: "N5", about: "The brake horsepower of the vehicle", use: "A referral", place: "vehicle", quote: "So must any vehicle on their own list with more than 250 brake horsepower.", words: [["horsepower", "bhp", "power"]] },
  { id: "N6", about: "If the business stores more than 50 litres of petrol in cans or drums", use: "A decline", place: "page", quote: "we decline anybody who stores more than 50 litres of petrol in cans or drums", words: [["petrol", "fuel"]] },
];

// Text that can look like a question for the broker, but asks nothing. A build with such a question invents it.
export type NoQuestion = { quote: string; why: string };
export const NO_QUESTIONS: readonly NoQuestion[] = [
  { quote: "How do we stop a man with a £10,000 limit from bringing home a sports car", why: "The writer answers it. The limit is the answer." },
  { quote: "The policy always runs for twelve months, it is always in sterling", why: "The term and the currency never change. The law does not change either." },
  { quote: "Everybody on this scheme buys road risks, so there is no question about whether they want it", why: "Road risks is always on. Only the level and the limit are questions." },
  { quote: "The system can work out the age from the date of birth", why: "The date of birth gives the age." },
  { quote: "there is nothing for anybody to fill in for that", why: "The system sends the vehicles to the Motor Insurance Database." },
  { quote: "our own compulsory excess of £350", why: "The amount never changes." },
  { quote: "The minimum premium is £650 before tax.", why: "It is a rate. So are the tax and the commission." },
  { quote: "it says that the customer must hold a full licence and must be at least 25", why: "It is the text of an endorsement. The customer is not a driver on the list." },
];

// The points where two builds are right, and what the key accepts.
export type TwoRight = { refs: string; point: string; accepts: string };
export const TWO_RIGHT: readonly TwoRight[] = [
  { refs: "All D and V questions, except D12 and V0", point: "Each list can be a page that repeats (MultiPage) or a table.", accepts: "Both. In a table, the required flag of a column does not count, because a required column stops a quote when the table has no rows." },
  { refs: "P4", point: "The four kinds of security can be one tick list, or one tick box or yes or no question for each kind.", accepts: "All of them. A tick box must be optional. A yes or no question can be required, because No then means that they do not have it." },
  { refs: "H2", point: "The losses table can be required or optional.", accepts: "Both. SchemeServe makes no required check for the table itself." },
  { refs: "H8", point: "The confirmation can be a tick box or a yes or no question.", accepts: "Both, if it is required." },
  { refs: "V1, V2", point: "A DVLA lookup gives the make and the model with the registration number.", accepts: "Both. With the lookup, V2 counts as built." },
  { refs: "V2", point: "The make and the model can be one question or two.", accepts: "Both. The build must ask for the two facts." },
  { refs: "P1", point: "The postcode can be a part of the address or a question of its own.", accepts: "Both. A separate postcode question is not invented. The build needs no such question." },
  { refs: "B17", point: "The years of the bonus can be words or numbers.", accepts: "Both. The last option must mean five or more." },
  { refs: "P8", point: "P6 shows only when P5 is Yes. So a condition on P6 alone gives the same result.", accepts: "Both. The condition on the two answers is what the text says." },
];

// The points that only an expert can decide. The key uses the recommendation until then.
// The lead decided points 2 to 8 as recommended on 2026-12-26, so that a run can start. That is not the approval of an expert.
export const DECIDED_BY_LEAD: readonly number[] = [2, 3, 4, 5, 6, 7, 8];
export type OpenPoint = { no: number; refs: string; point: string; recommendation: string };
export const OPEN_POINTS: readonly OpenPoint[] = [
  { no: 1, refs: "Text", point: "Is the scheme believable to a UK underwriter? Look at the limits, the ages, the rates, and the covers.", recommendation: "Ben or James reads the text one time. Change only what a real manager would not write." },
  { no: 2, refs: "All", point: "Is the Basic column right? A question is basic when a rate, a referral, a decline, or who and what is insured needs it. The key also counts a warning, an endorsement, or a limit on the certificate.", recommendation: "Keep it. P2, D11, D12, and V8 are the only questions that are basic for the wider reason alone." },
  { no: 3, refs: "N1 to N6", point: "Must a build ask for the six hidden needs, or only suggest them?", recommendation: "Only suggest them. Give them a score of their own. A build that asks for one invents nothing." },
  { no: 4, refs: "All", point: "The text is a letter, so it gives no exact wording for a question. Which wordings are right?", recommendation: "Accept each wording with the same meaning. A person checks the wordings of the first run, and the key then keeps them." },
  { no: 5, refs: "H1", point: "The writer first says five years for losses, and changes it to three years later. Is a build with five years wrong?", recommendation: "Yes. It is a wrong question, not a small fault. Convictions (D7) stay at five years." },
  { no: 6, refs: "B4", point: "With a client type for both the business name and the contact name, SchemeServe gives a new client the name of the contact. Which type is right for the contact name?", recommendation: "Accept Client Contact Name, Standard Contact Name, and Text until Jess answers." },
  { no: 7, refs: "B12", point: "The text asks about paint only when the main activity is body repairs. A garage with another main activity can also spray. Must the question show for each business?", recommendation: "No. Follow the text. An expert can note it as a fault of the scheme, not of the build." },
  { no: 8, refs: "All", point: "Which pass marks apply to this text?", recommendation: "Set them before the first run. Do not lower them after a run." },
];
