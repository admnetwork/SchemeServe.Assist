// A correct build of the second specification for the tests of its scorer. An agent wrote it from specification.txt. It does not read
// answer-key.ts, so that an error in the key does not hide in the test.

import { newColumn, newPage, newQuestion, newTable } from "../../../src/domain/change/apply";
import { newSchemeSet } from "../../../src/domain/build/new-scheme-set";
import type { Question, QuestionSet, QuestionTrigger, Rule } from "../../../src/domain/question-set/types";
import { rule, show } from "../perfect-build";

export type Row = [ref: string, text: string, controlType: string, options?: string[]];

const BUSINESS: Row[] = [
  ["B1", "Name of the business", "Client.CompanyName"],
  ["B2", "Type of business", "DropDown", ["Sole trader", "Partnership", "Limited company", "Limited liability partnership"]],
  ["B3", "Company registration number", "Text"],
  ["B4", "Contact name", "Standard.ContactName"],
  ["B5", "Contact email address", "Client.Email"],
  ["B6", "Contact telephone number", "Client.Phone"],
  ["B7", "Postal address", "Client.Address"],
  ["B8", "Has the business been trading for three years or more?", "YesNo"],
  ["B9", "How many years of motor trade experience does the owner have?", "Number"],
  ["B10", "Main activity", "DropDown", ["Vehicle sales", "Servicing and repairs", "Body repairs", "Tyre and exhaust fitting", "Valeting", "Breakdown and recovery", "MOT testing"]],
  ["B11", "Annual turnover", "Money"],
  ["B12", "Is paint sprayed at the premises?", "YesNo"],
  ["B13", "Is all the spraying done in a purpose-built booth?", "YesNo"],
  ["B14", "Cover start date", "InceptionDate"],
  ["B15", "Current insurer", "Text"],
  ["B16", "Target premium", "Money"],
  ["B17", "Years of no claims bonus", "DropDown", ["None", "1", "2", "3", "4", "5 or more"]],
  ["B18", "Was the no claims bonus earned on a motor trade policy or a private car policy?", "Radio", ["Motor trade policy", "Private car policy"]],
];
const COVER: Row[] = [
  ["C1", "Level of cover", "DropDown", ["Comprehensive", "Third party fire and theft", "Third party only"]],
  ["C2", "Limit for any one vehicle", "DropDown", ["£10,000", "£20,000", "£35,000", "£50,000"]],
  ["C3", "Voluntary excess", "DropDown", ["Nil", "£250", "£500", "£1,000"]],
  ["C4", "Is demonstration cover required?", "YesNo"],
  ["C5", "Are vehicles ever driven outside the United Kingdom?", "YesNo"],
  ["C6", "Is public and products liability required?", "YesNo"],
  ["C7", "Public and products liability limit", "DropDown", ["£1 million", "£2 million", "£5 million"]],
  ["C8", "Is employers liability required?", "YesNo"],
  ["C9", "Employer reference number", "EmployersReferenceNumber"],
  ["C10", "Does the business hold any trade plates?", "YesNo"],
  ["C11", "How many sets of trade plates?", "Number"],
];
const PREMISES: Row[] = [
  ["P1", "Address of the premises", "Address"],
  ["P2", "Type of premises", "DropDown", ["Commercial unit", "Railway arch", "Open yard", "Owner's home"]],
  ["P3", "Maximum value of all vehicles at the premises at any one time", "Money"],
  ["P4A", "Intruder alarm", "CheckBox"],
  ["P4B", "CCTV", "CheckBox"],
  ["P4C", "Locked compound", "CheckBox"],
  ["P4D", "Key safe", "CheckBox"],
  ["P5", "Is premises cover required?", "YesNo"],
  ["P6", "Is the building owned or rented?", "Radio", ["Owned", "Rented"]],
  ["P7", "Sum insured for tools and equipment", "Money"],
  ["P8", "Sum insured for the building", "Money"],
];
const DRIVER: Row[] = [
  ["D1", "Full name", "Text"],
  ["D2", "Date of birth", "DatePicker"],
  ["D3", "Relationship to the business", "DropDown", ["Owner", "Employee", "Family member"]],
  ["D4", "Type of licence", "DropDown", ["Full UK", "Full EU", "Provisional", "Other"]],
  ["D5", "Years that the full licence has been held", "Number"],
  ["D6", "Driving licence number", "Text"],
  ["D7", "Any motoring convictions in the last five years?", "YesNo"],
  ["D8", "Offence code, date and points of the convictions", "TextArea"],
  ["D9", "Does the driver have a medical condition that the DVLA must be told about?", "YesNo"],
  ["D10", "Use", "DropDown", ["Motor trade business only", "Motor trade business plus social, domestic and pleasure"]],
  ["D11", "Is the driver licensed to drive a vehicle over 3.5 tonnes?", "YesNo"],
];
const LEARNER: Row[] = [["D12", "Name of the person who sits beside the learner", "Text"]];
const VEHICLES: Row[] = [["V0", "Does the business own any vehicles that it keeps for its own use?", "YesNo"]];
const VEHICLE: Row[] = [
  ["V1", "Registration number", "Text"],
  ["V2", "Make and model", "Text"],
  ["V3", "Type of vehicle", "DropDown", ["Car", "Van", "Motorcycle", "Recovery truck"]],
  ["V4", "Value of the vehicle today", "Money"],
  ["V5", "Where is the vehicle kept overnight?", "DropDown", ["Locked garage", "At the premises", "On a driveway", "On the street"]],
  ["V6", "Has the vehicle been modified from the maker's specification?", "YesNo"],
  ["V7", "What was done to the vehicle?", "TextArea"],
  ["V8", "Does the vehicle have a tracking device?", "YesNo"],
];
const PAST: Row[] = [["H1", "Has the business or any driver had an accident, loss or claim in the last three years, whether or not an insurer paid for it?", "YesNo"]];
const LOSS: Row[] = [
  ["Date", "Date", "DatePicker"],
  ["Driver", "Driver involved", "Text"],
  ["What", "What happened", "TextArea"],
  ["Paid", "Amount paid", "Money"],
  ["Outstanding", "Amount outstanding", "Money"],
  ["Fault", "At fault", "YesNo"],
];
const LAST: Row[] = [
  ["H3", "Has an insurer ever refused the business, cancelled its policy or put special terms on it?", "YesNo"],
  ["H4", "What happened when the insurer did this?", "TextArea"],
  ["H5", "Has the owner, a partner or a director been bankrupt or insolvent, or does one of them have a county court judgment?", "YesNo"],
  ["H6", "Does the owner, a partner or a director have an unspent criminal conviction?", "YesNo"],
  ["H7", "Anything else that the underwriter should know", "TextArea"],
  ["H8", "The business has seen the driving licence of every person on the list", "YesNo"],
];

// The text says that these are optional. A tick box for a kind of security is optional too.
const OPTIONAL = ["B15", "B16", "D6", "H7", "P4A", "P4B", "P4C", "P4D"];
// The form name of each question is "F" and its ref, so that a test can name it. The scorer does not read form names.
export const fieldsOf = ([ref, text, controlType, options]: Row) => ({ formName: `F${ref}`, text, controlType, required: !OPTIONAL.includes(ref), options: (options ?? []).map((value) => ({ key: value, value })) });
const questions = (rows: Row[]) => rows.map((row) => newQuestion(fieldsOf(row)));
const list = (formName: string, text: string, controlType: string, rows: Row[], isRequired = true) => newTable({ formName, text, controlType, required: false, linkText: "Add", rowLimit: 15, columns: rows.map((row) => newColumn({ ...fieldsOf(row), ...(isRequired ? {} : { required: false }) })) });

export const moreThan = (testQuestionName: string, value: string): Rule => ({ ...rule(testQuestionName, value, "GREATER_THAN"), testValueType: "Decimal" });
export const showWhen = (targetQuestion: string, ...rules: Rule[]): QuestionTrigger => ({ action: "Show", targetQuestion, rules });

function pageOf(id: string, title: string, own: Question[], questionTriggers: QuestionTrigger[] = []) {
  return { ...newPage({ questionPageId: id, pageTitle: title, stubTitle: title }), questions: own, questionTriggers };
}

export function perfectSecond(): QuestionSet {
  const base = newSchemeSet();
  const pages = [
    pageOf("PageA", "The business", questions(BUSINESS), [
      show("FB3", "FB2", "Limited company"),
      show("FB3", "FB2", "Limited liability partnership"),
      show("FB9", "FB8", "No"),
      show("FB12", "FB10", "Body repairs"),
      show("FB13", "FB12", "Yes"),
      ...["1", "2", "3", "4", "5 or more"].map((years) => show("FB18", "FB17", years)),
    ]),
    pageOf("PageB", "The cover", questions(COVER), [show("FC7", "FC6", "Yes"), show("FC9", "FC8", "Yes"), show("FC11", "FC10", "Yes")]),
    pageOf("PageC", "The premises", questions(PREMISES), [show("FP6", "FP5", "Yes"), show("FP7", "FP5", "Yes"), showWhen("FP8", rule("FP5", "Yes"), rule("FP6", "Owned"))]),
    pageOf("PageD", "The drivers", [list("Drivers", "Drivers", "MultiPage", DRIVER), ...questions(LEARNER)], [show("Drivers_FD8", "Drivers_FD7", "Yes"), show("Drivers_FD11", "FB10", "Breakdown and recovery"), show("FD12", "Drivers_FD4", "Provisional")]),
    pageOf("PageE", "The vehicles", [...questions(VEHICLES), list("Vehicles", "Vehicles of the business", "MultiPage", VEHICLE)], [show("Vehicles", "FV0", "Yes"), show("Vehicles_FV7", "Vehicles_FV6", "Yes"), showWhen("Vehicles_FV8", moreThan("Vehicles_FV4", "30000"))]),
    pageOf("PageF", "The past", [...questions(PAST), list("FH2", "Accidents, losses and claims", "TableControl", LOSS, false), ...questions(LAST)], [show("FH2", "FH1", "Yes"), show("FH4", "FH3", "Yes")]),
  ];
  return { ...base, questionPages: [...pages, ...base.questionPages] };
}
