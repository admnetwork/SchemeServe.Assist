import type { QuestionSet } from "../src/domain/question-set/types";
import { page, q, rule, setOf, show, yesNo } from "./property-owners-set";

// A synthetic set with the form names of the sample review (src/domain/ingest/sample-review.ts). The options, defaults,
// and texts are made up. YearBuilt is a required question that no fact answers. LegalNotes is a required question
// that the Yes of the legal expenses gate brings into play.
export function sampleReviewSet(): QuestionSet {
  return setOf([
    page(
      "Proposer",
      [
        q("Insured_Name", "Client.CompanyName", { required: true, text: "Proposer name" }),
        q("Contact_Name", "Client.ContactName", {
          required: true,
          text: "Contact name",
          options: [
            { key: "Mr", value: "Mr" },
            { key: "Ms", value: "Ms" },
          ],
        }),
        q("PersonPosition", "Text", { required: true, text: "Position of the contact" }),
        q("PolicyholderType", "DropDown", {
          required: true,
          text: "Policyholder type",
          defaultValue: "-select-",
          options: [
            { key: "-select-", value: "-select-" },
            { key: "Micro Enterprise customer", value: "Micro Enterprise customer" },
            { key: "Commercial SME customer", value: "Commercial SME customer" },
          ],
        }),
        q("Start_Date", "InceptionDate", { defaultValue: "Today", text: "Start date" }),
        q("YearBuilt", "Number", { required: true, text: "In what year was the building built?" }),
      ],
      [],
      { pageTitle: "Proposer details" },
    ),
    page(
      "Cover",
      [
        q("EL_Limit", "DropDown", {
          text: "Employers liability limit",
          defaultValue: "0",
          options: [
            { key: "NIL", value: "0" },
            { key: "£10,000,000", value: "10000000" },
          ],
        }),
        q("POL_Required", "DropDown", {
          text: "Property owners liability limit",
          options: [
            { key: "NIL", value: "0" },
            { key: "£2,000,000", value: "2000000" },
            { key: "£5,000,000", value: "5000000" },
          ],
        }),
        q("Terrorism", "Radio", { text: "Is terrorism cover required?", options: yesNo() }),
        q("Legal_Expenses_Required", "Radio", { text: "Do you require legal expenses cover?", defaultValue: "No", options: yesNo() }),
        q("TenancyAgreementsNumberOfProperties", "DropDown", {
          text: "How many tenancy agreements?",
          options: [
            { key: "1", value: "1" },
            { key: "2-5", value: "2-5" },
            { key: "6-10", value: "6-10" },
          ],
        }),
        q("LegalNotes", "Text", { required: true, text: "Legal expenses notes" }),
      ],
      [
        show("TenancyAgreementsNumberOfProperties", rule("Legal_Expenses_Required", "EQUAL", "String", "Yes")),
        show("LegalNotes", rule("Legal_Expenses_Required", "EQUAL", "String", "Yes")),
      ],
      { pageTitle: "Cover" },
    ),
    page(
      "Claims",
      [q("Target_Premium", "Money", { text: "Target premium" }), q("Any_Claims", "Radio", { text: "Any claims?", options: yesNo() })],
      [],
      { pageTitle: "Premium and claims" },
    ),
  ]);
}

// The :initialise defaults of the set, as Core gives them. The values are synthetic.
export function sampleReviewDefaults(): { questionName: string; value: string }[] {
  return [
    { questionName: "Start_Date", value: "Today" },
    { questionName: "PolicyholderType", value: "-select-" },
    { questionName: "EL_Limit", value: "0" },
    { questionName: "Legal_Expenses_Required", value: "No" },
  ];
}
