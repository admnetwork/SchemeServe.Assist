// How the scorer finds a question of the second specification in other words, and what a wording must hold.
//
// - MORE_WORDS: more words that can find a question. A match by words is always "to check". It never counts as built.
// - ACCEPTED: the exact wordings that an expert accepts. They count as built. It is empty until a person reads a real build.
// - NUMBERS: the number that a wording must have. Another number makes it a wrong question, such as the period of the losses.
//
// Nobody read a build of this specification when these words were written. After a run, add only a wording to ACCEPTED. A new word in
// MORE_WORDS can find more questions, but it can never pass one.

import type { Words } from "./answer-key";

const w = (words: string[][], not: string[] = []): Words => ({ words, not });
const BUSINESS = ["business", "company", "firm", "insured", "proposer", "client", "customer", "trader"];
const VEHICLE = ["vehicle", "vehicles", "car", "cars"];
const PAST = ["accident", "accidents", "loss", "losses", "claim", "claims", "incident", "incidents"];
const LEARNER = ["learner", "provisional", "supervise", "supervises", "supervising", "supervisor", "accompany", "accompanies", "accompanying", "beside", "sit", "sits"];

export const MORE_WORDS: Readonly<Record<string, readonly Words[]>> = {
  B1: [w([[...BUSINESS, "policyholder"], ["name", "called"]], ["contact", "insurer", "person", "driver", "vehicle"])],
  B2: [w([[...BUSINESS, "entity"], ["kind", "sort", "form", "constitution", "entity", "status", "type"]], ["premises", "cover", "licence", "liability"])],
  B3: [w([["company", "registration", "registered", "crn"], ["number", "no", "crn"]], ["vehicle", "tax", "vat"])],
  B4: [w([["contact"], ["person", "who", "main"]], ["email", "telephone", "phone", "number", "address"])],
  B6: [w([["contact"], ["number"]])],
  B7: [w([["address"], ["post", "letters", "write", "contact", "correspondence", "mailing", ...BUSINESS]], ["email", "premises"])],
  B8: [w([["trading", "traded", "trade", "established", "operating", "business"], ["three", "3"], ["years"]], ["experience", ...PAST, "lived"])],
  B9: [w([["experience", "experienced", "worked"], ["years", "long"]])],
  B10: [w([["activity", "activities", "trade"], ["main", "primary", "principal", "business"]], ["plates", "experience", "years", "use"])],
  B12: [w([["paint", "painting"]], ["booth"])],
  B14: [w([["start", "starts", "begin", "begins", "commence", "inception", "effective"], ["date", "when", "cover", "policy"]])],
  B15: [w([["who", "insurer", "insurers"], ["insures", "current", "currently", "present", "existing", "moment"]], ["refused", "declined", "premium"])],
  B16: [w([["premium", "price"]], ["insurer"])],
  B17: [w([["claims", "ncb", "ncd"], ["bonus", "ncb", "ncd", "discount"]], ["earned", "where", "source", "which"])],
  B18: [w([["bonus", "ncb", "ncd", "discount"], ["earned", "where", "source", "which", "policy", "private"]])],
  C1: [w([["cover"], ["level", "type", "comprehensive"]], ["premises", "demonstration"])],
  C2: [w([["limit", "indemnity", "maximum", "most"], VEHICLE], ["premises", "liability", "time"])],
  C3: [w([["excess"]], ["compulsory"])],
  C4: [w([["demonstration", "demonstrations", "demo"]])],
  C5: [w([["outside", "abroad", "overseas", "foreign", "europe"]])],
  C6: [w([["public", "products"], ["liability"]], ["limit", "indemnity"])],
  C7: [w([["limit", "indemnity"], ["liability", "public", "products"]], ["vehicle"])],
  C8: [w([["employers", "employer", "el"], ["liability", "el"]], ["reference", "number", "ern"])],
  C9: [w([["ern"]]), w([["reference"], ["employer", "employers", "hmrc", "paye"]])],
  C10: [w([["plates", "plate"]], ["many", "number", "sets"])],
  C11: [w([["plates", "plate"], ["many", "number", "sets"]])],
  P1: [w([["premises", "trading", "business", "work", "site", "risk"], ["address", "where"]], ["postal", "correspondence", "mailing", "kept"])],
  P2: [w([["premises", "place", "site"], ["type", "sort", "kind", "what"]], ["cover", "worth", "value"])],
  P3: [w([[...VEHICLE], ["value", "worth"], ["premises", "time", "total", "maximum", "most"]], ["limit"])],
  P4: [w([["security", "protections"]])],
  P5: [w([["premises", "buildings", "property"], ["cover", "insure", "insurance"]], ["type", "sum", "security"])],
  P6: [w([["building", "premises"], ["owned", "own", "owns", "rented", "rent", "leased", "tenure"]], ["vehicles", "home"])],
  P7: [w([["tools", "equipment"]])],
  P8: [w([["building", "buildings"], ["sum", "value", "insured", "rebuild"]], ["tools", "equipment"])],
  D1: [w([["driver", "drivers"], ["name"]], [...LEARNER])],
  D2: [w([["birth", "dob"]])],
  D3: [w([["driver", "relationship", "role", "capacity"], ["business", "relationship", "role", "capacity"]], ["licence", "use", "convictions", "medical"])],
  D4: [w([["licence"], ["type", "kind", "sort", "which"]], ["number", "years"])],
  D5: [w([["licence"], ["years", "long", "held"]], ["number", "type"])],
  D6: [w([["licence"], ["number", "no"]], ["years", "type"])],
  D7: [w([["conviction", "convictions", "offences", "endorsements"], ["motoring", "driving", "driver", "licence", "years"]], ["code", "details", "points", "criminal", "unspent"])],
  D8: [w([["conviction", "convictions", "offence", "offences"], ["code", "codes", "details", "points", "describe"]])],
  D9: [w([["medical", "health"]]), w([["dvla"], ["condition", "conditions"]])],
  D10: [w([["use", "uses"], ["class", "type", "which", "what", "driver", "social", "domestic"]], ["own", "vehicles"]), w([["social"], ["domestic"]])],
  D11: [w([["tonnes", "tonne"]]), w([["licensed", "licence", "entitled"], ["3", "c1", "heavy", "truck"]], ["convictions", "years", "number"])],
  D12: [w([["name", "who"], LEARNER])],
  V0: [w([["own", "owns", "owned"], [...VEHICLE]], ["registration", "modified", "worth", "value", "outside", "kept"])],
  V1: [w([["registration", "reg", "vrn"]], ["company"])],
  V2: [w([["make", "model"]])],
  V3: [w([["type", "kind", "sort"], ["vehicle"]], ["cover", "limit"])],
  V4: [w([["value", "worth"], ["vehicle", "current", "today"]], ["premises", "limit", "sum", "time"])],
  V5: [w([["overnight", "night", "parked"]])],
  V6: [w([["modified", "modifications", "modification", "altered"]], ["what", "details", "describe", "done"])],
  V7: [w([["modified", "modifications", "modification", "altered"], ["what", "details", "describe", "description", "done"]])],
  V8: [w([["tracking", "tracker"]])],
  H1: [w([PAST, ["any", "had", "has", "have", "years"]], ["bonus", "ncb"])],
  H2: [w([[...PAST, "history"]])],
  H3: [w([["insurer", "insurers", "insurance", "cover", "policy"], ["refused", "declined", "turned", "cancelled", "special"]], ["details", "happened", "describe", "what"])],
  H4: [w([["happened", "details", "describe", "explain", "what", "why"], ["insurer", "insurers", "refusal", "refused", "declined", "cancelled", "cancellation", "special", "terms"]])],
  H5: [w([["bankrupt", "bankruptcy", "insolvent", "insolvency", "judgment", "judgments", "judgement", "ccj", "ccjs"]])],
  H6: [w([["criminal", "unspent"]])],
  H7: [w([["anything", "additional", "further", "other", "else"], ["information", "underwriter", "know", "notes"]])],
  H8: [w([["licence", "licences"], ["confirm", "confirms", "confirmation", "seen", "checked", "inspected"]])],
};

// Give the ref and the exact text of the question.
export const ACCEPTED: Readonly<Record<string, readonly string[]>> = {};

// is: the number of the text. must: a wording without a number is also not certain. words: why another number is wrong.
export type NumberRule = { is: number; must: boolean; why: string };
export const NUMBERS: Readonly<Record<string, NumberRule>> = {
  B8: { is: 3, must: true, why: "The text asks about three years of trading." },
  D7: { is: 5, must: true, why: "The text keeps five years for the motoring convictions." },
  D11: { is: 3.5, must: true, why: "The text asks about a vehicle over 3.5 tonnes." },
  H1: { is: 3, must: true, why: "The text corrects the period of the losses to three years." },
  H2: { is: 3, must: false, why: "The text corrects the period of the losses to three years." },
};

// The words that turn the question of B8 around. Its answer Yes then has the meaning of No.
export const TURNED: Readonly<Record<string, readonly string[]>> = { B8: ["less", "fewer", "under"] };

// A list of two answers that a build can ask as one yes or no question. yes is the answer that Yes stands for.
export const AS_YES_NO: Readonly<Record<string, readonly { yes: string; words: string[]; not: string[] }[]>> = {
  P6: [{ yes: "Owned", words: ["own", "owns", "owned"], not: ["rent", "rented", "lease", "leased"] }, { yes: "Rented", words: ["rent", "rents", "rented"], not: ["own", "owns", "owned"] }],
  B18: [{ yes: "Motor trade policy", words: ["motor"], not: ["private"] }, { yes: "Private car policy", words: ["private"], not: ["motor"] }],
  D10: [{ yes: "Motor trade business plus social, domestic and pleasure", words: ["social", "domestic", "pleasure"], not: ["only"] }],
};

// The words that find each kind of security, in the order of the options of P4.
export const SECURITY_WORDS: readonly Words[] = [w([["alarm", "alarms"]]), w([["cctv", "cameras", "camera"]]), w([["compound"]]), w([["safe", "keysafe"]], ["driver", "vehicle"])];

// The answers that no rule and no rate names. Each other answer of a list is necessary.
export const NOT_NEEDED: Readonly<Record<string, readonly string[]>> = {
  B2: ["Sole trader", "Partnership"],
  P2: ["Commercial unit", "Railway arch", "Open yard"],
  P4: ["CCTV", "Key safe"],
  D3: ["Owner", "Employee", "Family member"],
  D4: ["Full EU", "Other"],
  V5: ["Locked garage", "At the premises", "On a driveway"],
};
