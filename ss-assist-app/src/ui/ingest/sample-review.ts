import type { Mapping } from "../../domain/ingest/facts";
import type { ClefProposal } from "../../domain/ingest/resolve";
import type { Submission } from "../../domain/ingest/submission";

// The sample of the facts review (slice 5 Task 10). It is a fixture mapping with no model call. Task 11 replaces it
// with the model's mapping. Every name, figure, and line here is made up. The destinations are form names of the
// residential and commercial property owners set (scheme 71616 on dev). On another scheme, code reports each
// destination that the set does not have.
// The sample gives misfits by a mapped value that is not an option, a gate, a conflict, a replaced fact, and a fact
// that is not relevant. Clef's proposals are fixed sample values.

export const SAMPLE_SUBMISSION_NAME = "sample-property-owners-submission.md";

export const SAMPLE_SUBMISSION_TEXT = `# Property owners submission (sample, all made up)

Page 1: Proposer
Insured: Larchmont Lettings Ltd
Contact: Ms Rhona Pell, Director
Policyholder type: Small business
Start date: to be confirmed
Cover from 1 February 2027

Page 2: Cover
Employers liability: £10,000,000
Property owners liability: £3m
Terrorism cover: not wanted
Legal expenses: 7 tenancy agreements

Page 3: Premium and claims
Target premium: 4200
Budget for the premium: 4500
Claims: none in the last five years
The broker's office closes at 5pm on Fridays.
`;

export function sampleSubmission(): Submission {
  return { name: SAMPLE_SUBMISSION_NAME, kind: "markdown", text: SAMPLE_SUBMISSION_TEXT, characters: [...SAMPLE_SUBMISSION_TEXT].length };
}

function fact(id: string, topic: string, label: string, value: string, quote: string) {
  return { id, topic, label, value, source: "submission" as const, quote };
}

export const SAMPLE_MAPPING: Mapping = {
  facts: [
    fact("f1", "proposer", "Insured name", "Larchmont Lettings Ltd", "Insured: Larchmont Lettings Ltd"),
    fact("f2", "proposer", "Contact name", "Ms Rhona Pell", "Contact: Ms Rhona Pell"),
    fact("f3", "proposer", "Contact position", "Director", "Ms Rhona Pell, Director"),
    fact("f4", "proposer", "Policyholder type", "Small business", "Policyholder type: Small business"),
    fact("f5", "cover", "Start date", "to be confirmed", "Start date: to be confirmed"),
    fact("f6", "cover", "Start date", "1 February 2027", "Cover from 1 February 2027"),
    fact("f7", "cover", "Employers liability limit", "£10,000,000", "Employers liability: £10,000,000"),
    fact("f8", "cover", "Property owners liability limit", "£3m", "Property owners liability: £3m"),
    fact("f9", "cover", "Terrorism cover", "not wanted", "Terrorism cover: not wanted"),
    fact("f10", "cover", "Tenancy agreements", "7", "Legal expenses: 7 tenancy agreements"),
    fact("f11", "premium", "Target premium", "4200", "Target premium: 4200"),
    fact("f12", "premium", "Target premium", "4500", "Budget for the premium: 4500"),
    fact("f13", "claims", "Claims", "none in the last five years", "Claims: none in the last five years"),
    fact("f14", "broker", "Office hours", "closes at 5pm on Fridays", "The broker's office closes at 5pm on Fridays."),
  ],
  dispositions: [
    { factId: "f1", state: "mapped", destination: { kind: "question", name: "Insured_Name" }, value: "Larchmont Lettings Ltd" },
    { factId: "f2", state: "mapped", destination: { kind: "question", name: "Contact_Name" }, value: { Title: "Ms", Firstname: "Rhona", Surname: "Pell" } },
    { factId: "f3", state: "mapped", destination: { kind: "question", name: "PersonPosition" }, value: "Director" },
    { factId: "f4", state: "mapped", destination: { kind: "question", name: "PolicyholderType" }, value: "Small business" },
    { factId: "f5", state: "replaced", reason: "A later line gives the start date.", replacedBy: "f6" },
    { factId: "f6", state: "mapped", destination: { kind: "question", name: "Start_Date" }, value: "2027-02-01", conversion: "1 February 2027 as yyyy-MM-dd." },
    { factId: "f7", state: "mapped", destination: { kind: "question", name: "EL_Limit" }, value: "10000000", conversion: "£10,000,000 as a plain number." },
    { factId: "f8", state: "mapped", destination: { kind: "question", name: "POL_Required" }, value: "3000000", conversion: "£3m is 3,000,000." },
    { factId: "f9", state: "mapped", destination: { kind: "question", name: "Terrorism" }, value: "No", conversion: "Not wanted means No." },
    {
      factId: "f10",
      state: "mapped",
      destination: { kind: "question", name: "TenancyAgreementsNumberOfProperties" },
      value: "6-10",
      conversion: "7 is in the band 6-10.",
    },
    { factId: "f11", state: "mapped", destination: { kind: "question", name: "Target_Premium" }, value: "4200" },
    { factId: "f12", state: "mapped", destination: { kind: "question", name: "Target_Premium" }, value: "4500" },
    { factId: "f13", state: "mapped", destination: { kind: "question", name: "Any_Claims" }, value: "No", conversion: "None in five years means No." },
    { factId: "f14", state: "not relevant", reason: "The office hours of the broker. No question asks them." },
  ],
};

// Clef's sample proposals, by decision key (resolve.ts). One misfit is above the threshold and one is below it.
export const SAMPLE_CLEF: ReadonlyMap<string, ClefProposal> = new Map([
  ["misfit:POLICYHOLDERTYPE", { option: "Micro Enterprise customer", score: 0.91 }],
  ["misfit:POL_REQUIRED", { option: "5000000", score: 0.62 }],
  ["gate:LEGAL_EXPENSES_REQUIRED", { option: "Yes", score: 0.93 }],
]);
