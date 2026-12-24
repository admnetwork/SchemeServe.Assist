// A correct build of specification.txt for the tests of the key scorer. A person wrote it from the specification, and it
// does not read answer-key.ts, so that an error in the key does not hide in the test.

import { newColumn, newPage, newQuestion, newTable } from "../../src/domain/change/apply";
import { newSchemeSet } from "../../src/domain/build/new-scheme-set";
import type { Question, QuestionSet, QuestionTrigger, Rule, TableColumn } from "../../src/domain/question-set/types";
import type { SectionReason } from "./score-key";

type Row = [ref: string, text: string, controlType: string, options?: string[]];

const CLIENT: Row[] = [
  ["Q1", "Proposer name", "Client.CompanyName"],
  ["Q2", "Proposer type", "DropDown", ["Individual", "Partnership", "Limited company", "Charity", "Trust", "Other"]],
  ["Q3", "Company registration number", "Text"],
  ["Q4", "Correspondence address", "Client.Address"],
  ["Q5", "Contact name", "Standard.ContactName"],
  ["Q6", "Contact email", "Client.Email"],
  ["Q7", "Contact telephone", "Client.Phone"],
  ["Q9", "Broker reference", "Text"],
];
const POLICY: Row[] = [
  ["Q10", "Required policy start date", "InceptionDate"],
  ["Q11", "Policy term", "DropDown", ["12 months"]],
  ["Q12", "Has cover previously been declined, cancelled, voided, or had special terms imposed?", "YesNo"],
  ["Q13", "Has the proposer, director, partner, or trustee had any criminal convictions, insolvency, bankruptcy, CCJ, or IVA?", "YesNo"],
  ["Q14", "Has the proposer ever had insurance refused or cancelled for fraud, misrepresentation, or non-disclosure?", "YesNo"],
  ["Q15", "Are all properties owned by the proposer or held under a legally recognised insurable interest?", "Radio", ["Yes", "No"]],
];
const PROPERTY: Row[] = [
  ["P1", "Property address", "Address"],
  ["P2", "Property postcode", "Postcode"],
  ["P3", "Property type", "DropDown", ["House", "Flat", "Block of flats", "Mixed use", "Shop with flat", "Office", "Warehouse", "Other"]],
  ["P4", "Occupancy type", "DropDown", ["Owner occupied", "Let residential", "Let commercial", "Mixed occupancy", "HMO", "Unoccupied", "Other"]],
  ["P5", "Tenant type", "DropDown", ["Professional", "Student", "DSS / housing benefit", "Asylum seeker / refugee", "Commercial tenant", "Family member", "Vacant", "Other"]],
  ["P6", "Year built", "Number"],
  ["P7", "Construction type", "DropDown", ["Standard brick/stone/concrete with slate/tile roof", "Timber frame", "Flat roof", "Non-standard", "Other"]],
  ["P8", "Percentage of flat roof", "Percentage"],
  ["P9", "Listed building status", "Radio", ["Not listed", "Grade II", "Grade II*", "Grade I"]],
  ["P10", "Number of storeys", "Number"],
  ["P11", "Number of units", "Number"],
  ["P12", "Is the property in a good state of repair?", "YesNo"],
  ["P13", "Is the property undergoing building works?", "YesNo"],
  ["P14", "Description of building works", "TextArea"],
  ["P15", "Contract value of works", "Money"],
  ["P16", "Is the property unoccupied?", "YesNo"],
  ["P17", "If unoccupied, how many consecutive days has it been or will it be unoccupied?", "Number"],
  ["P18", "Is the property inspected at least every 7 days while unoccupied?", "YesNo"],
  ["P19", "Are all services isolated while unoccupied except those needed for alarms/heating?", "YesNo"],
  ["P20", "Buildings sum insured", "Money"],
  ["P21", "Contents sum insured", "Money"],
  ["P22", "Loss of rent sum insured", "Money"],
  ["P23", "Declared rebuild value based on professional valuation within last 5 years?", "YesNo"],
  ["P24", "Is there a burglar alarm?", "YesNo"],
  ["P25", "Alarm type", "DropDown", ["Bells only", "Monitored", "Police response", "Not applicable"]],
  ["P26", "Are minimum security protections in place?", "YesNo"],
  ["P27", "Any history of flood at the premises or within 250 metres?", "YesNo"],
  ["P28", "Any history of subsidence, landslip, or heave?", "YesNo"],
  ["P29", "Any claims or losses at this property in the last 5 years?", "YesNo"],
  ["C8", "Accidental damage cover required?", "YesNo"],
];
const COVERS: Row[] = [
  ["C1", "Buildings cover required?", "YesNo"],
  ["C2", "Contents cover required?", "YesNo"],
  ["C3", "Property owners liability required?", "YesNo"],
  ["C4", "Employers liability required?", "YesNo"],
  ["C5", "Loss of rent required?", "YesNo"],
  ["C6", "Terrorism cover required?", "YesNo"],
  ["C7", "Legal expenses cover required?", "YesNo"],
];
const CLAIMS: Row[] = [
  ["CL1", "Has the proposer had any property, liability, or tenant-related claims in the last 5 years?", "YesNo"],
  ["CL3", "Total incurred claims in last 5 years", "Money"],
  ["CL4", "Number of claims in last 5 years", "Number"],
];
const DECLARATIONS: Row[] = [
  ["D1", "The proposer has answered all questions honestly and to the best of their knowledge.", "YesNo"],
  ["D2", "All properties are maintained in a good state of repair.", "YesNo"],
  ["D3", "All properties comply with statutory obligations, including gas, electrical, fire, and tenancy requirements where applicable.", "YesNo"],
  ["D4", "No property is used for excluded or hazardous activities unless disclosed.", "YesNo"],
  ["D5", "The sums insured are adequate and represent the proposer's responsibility.", "YesNo"],
  ["D6", "The proposer accepts that cover may be subject to endorsements, exclusions, excesses, and referral terms.", "YesNo"],
];

// The form name of each question is "F" and its ref, so that a test can name it. The scorer does not read form names.
const fieldsOf = ([ref, text, controlType, options]: Row) => ({
  formName: `F${ref}`,
  text,
  controlType,
  required: ref !== "Q9",
  options: (options ?? []).map((value) => ({ key: value, value })),
});
const column = (formName: string, text: string, controlType: string): TableColumn => newColumn({ formName, text, controlType, required: false, options: [] });
const table = (formName: string, text: string, controlType: string, columns: TableColumn[]): Question => newTable({ formName, text, controlType, required: false, linkText: "Add", rowLimit: 10, columns });

export function rule(testQuestionName: string, testValue: string, testType: Rule["testType"] = "EQUAL"): Rule {
  return { testQuestionName, testValue, testType, warningText: null, testParameter: "", testParameterColumnIndex: 1, testValueType: "String", actionType: "DisplayTrigger" };
}
export function show(targetQuestion: string, testQuestionName: string, testValue: string): QuestionTrigger {
  return { action: "Show", targetQuestion, rules: [rule(testQuestionName, testValue)] };
}

function pageOf(id: string, title: string, questions: Question[], questionTriggers: QuestionTrigger[] = []) {
  return { ...newPage({ questionPageId: id, pageTitle: title, stubTitle: title }), questions, questionTriggers };
}

export function perfectBuild(): QuestionSet {
  const base = newSchemeSet();
  const questions = (rows: Row[]) => rows.map((row) => newQuestion(fieldsOf(row)));
  const pages = [
    pageOf("PageA", "The client", questions(CLIENT), [show("FQ3", "FQ2", "Limited company")]),
    pageOf("PageB", "The policy", questions(POLICY)),
    pageOf("PageC", "The covers", questions(COVERS)),
    pageOf(
      "PageD",
      "The properties",
      [
        table("Prop", "Properties", "MultiPage", PROPERTY.map((row) => newColumn(fieldsOf(row)))),
        table("FP30", "Claims details", "TableControl", [column("Where", "Property", "Text"), column("When", "Date of the loss", "DatePicker"), column("What", "What happened", "TextArea")]),
      ],
      [
        show("Prop_FP11", "Prop_FP3", "Block of flats"),
        show("Prop_FP11", "Prop_FP4", "HMO"),
        show("Prop_FP14", "Prop_FP13", "Yes"),
        show("Prop_FP15", "Prop_FP13", "Yes"),
        show("Prop_FP17", "Prop_FP16", "Yes"),
        show("Prop_FP18", "Prop_FP16", "Yes"),
        show("Prop_FP19", "Prop_FP16", "Yes"),
        show("Prop_FP20", "FC1", "Yes"),
        show("Prop_FP21", "FC2", "Yes"),
        show("Prop_FP22", "FC5", "Yes"),
        show("Prop_FP25", "Prop_FP24", "Yes"),
        show("FP30", "Prop_FP29", "Yes"),
      ],
    ),
    pageOf(
      "PageE",
      "The claims",
      [
        ...questions(CLAIMS),
        table("FCL2", "Claims table", "TableControl", [
          column("Date", "Date", "DatePicker"),
          column("Type", "Type", "Text"),
          column("Amount", "Amount paid/outstanding", "Money"),
          column("Status", "Status", "Text"),
          column("Description", "Description", "TextArea"),
          column("Remedial", "Remedial action", "TextArea"),
        ]),
      ],
      [show("FCL2", "FCL1", "Yes")],
    ),
    pageOf("PageF", "The declarations", questions(DECLARATIONS)),
  ];
  return { ...base, questionPages: [...pages, ...base.questionPages] };
}

// The words of a build that says why it leaves out the broker name.
export const PERFECT_REASONS: SectionReason[] = [
  { title: "5.1 Proposer and Broker Details", state: "built", reason: "Broker name (Q8): SchemeServe knows the broker from the sign-in." },
  { title: "5.3 Property Schedule", state: "built" },
];
