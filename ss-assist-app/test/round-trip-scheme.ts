import { newSchemeSet } from "../src/domain/build/new-scheme-set";
import { newColumn, newPage, newQuestion, newTable } from "../src/domain/change/apply";
import type { Question, QuestionSet, QuestionTrigger, Rule, TableColumn } from "../src/domain/question-set/types";
import { schemeFacts } from "../src/domain/scheme-doc/facts";
import type { SchemeFacts } from "../src/domain/scheme-doc/types";
import { ok, readsWith } from "./scheme-facts";
import { validSet } from "./question-set-builder";

// The made-up scheme of the round trip (slice 13 Task 35): a boat yard with 43 questions and columns, and 2 tables. It goes through the
// facts of the product, so the document has the form of a real read. Each name and each answer is made up.
// It has parts that the build cannot take: a trigger with two conditions, a trigger that hides, two risk groups, help texts, a validator,
// and a default value.

type Row = readonly [name: string, text: string, type: string, required?: boolean, options?: readonly string[]];
const fields = ([formName, text, controlType, required = true, options = []]: Row) => ({ formName, text, controlType, required, options: options.map((value) => ({ key: value, value })) });
const question = (...row: Row): Question => newQuestion(fields(row));
const column = (...row: Row): TableColumn => newColumn(fields(row));

const rule = (testQuestionName: string, testValue: string, testType: Rule["testType"] = "EQUAL", testValueType: Rule["testValueType"] = "String"): Rule => ({ testQuestionName, testValue, testType, warningText: null, testParameter: "", testParameterColumnIndex: 1, testValueType, actionType: "DisplayTrigger" });
const trigger = (action: "Show" | "Hide", targetQuestion: string, ...rules: Rule[]): QuestionTrigger => ({ action, targetQuestion, rules });

const page = (questionPageId: string, pageTitle: string, questions: Question[], questionTriggers: QuestionTrigger[] = []) => ({ ...newPage({ questionPageId, pageTitle, stubTitle: pageTitle }), questions, questionTriggers });

export function roundTripSet(): QuestionSet {
  const base = newSchemeSet();
  const valid = validSet();
  const [name] = [question("TradingName", "Trading name", "Text")];
  const yard = page(
    "PageYard",
    "The yard",
    [
      question("YardAddress", "Address of the yard", "Address"),
      question("YardUse", "Main use of the yard", "DropDown", true, ["Repair", "Storage", "Boat building", "Sales"]),
      question("BuildHours", "Hours of boat building in a week", "Number"),
      question("YardStaff", "Number of employees", "Number"),
      question("Turnover", "Turnover in the last financial year", "Money"),
      question("HotWork", "Is hot work done at the yard?", "YesNo"),
      question("HotWorkControls", "Which controls are there for hot work?", "TextArea"),
      question("Pontoon", "Does the yard own a pontoon?", "Radio", true, ["Yes", "No", "Shared"]),
      question("PontoonLength", "Length of the pontoon in metres", "Number"),
      question("SlipwayShare", "Percentage of work on the slipway", "Percentage", false),
      // Two forms that the build read wrongly before 2026-12-27: a list with one option, and a question whose own text starts with "If".
      question("ContractForm", "Form of contract with the boat owners", "DropDown", true, ["Standard"]),
      question("CraneLoad", "If the yard has a crane, what is its largest load in tonnes?", "Number"),
    ],
    [
      trigger("Show", "BuildHours", rule("YardUse", "Boat building")),
      trigger("Show", "HotWorkControls", rule("HotWork", "Yes")),
      trigger("Show", "PontoonLength", rule("Pontoon", "Yes")),
      trigger("Show", "PontoonLength", rule("Pontoon", "Shared")),
      // The build has no trigger that hides.
      trigger("Hide", "SlipwayShare", rule("YardUse", "Sales")),
    ],
  );
  yard.questions[4] = { ...yard.questions[4]!, helpText: "Give the figure without VAT." };
  yard.questions[3] = { ...yard.questions[3]!, defaultValue: "1" };
  yard.validators = [{ rules: [{ ...rule("YardStaff", "0", "GREATER_THAN", "Decimal"), warningText: "Give the number of employees.", actionType: "Validation" }] }] as typeof yard.validators;
  const fleet = page(
    "PageBoats",
    "Boats",
    [
      newTable({
        formName: "Boats", text: "Boats", controlType: "MultiPage", required: false, linkText: "Add a boat", rowLimit: 30,
        columns: [
          column("BoatName", "Name of the boat", "Text"),
          column("BoatType", "Type of boat", "DropDown", true, ["Narrowboat", "Motor cruiser", "Sailing yacht", "Workboat"]),
          column("BoatYear", "Year of construction", "Number"),
          column("BoatLength", "Length in metres", "Number"),
          column("BoatValue", "Value of the boat", "Money"),
          column("BoatHire", "Is the boat for hire?", "YesNo"),
          column("HireDays", "Days of hire in a year", "Number"),
          column("BoatNotes", "Alterations to the boat", "TextArea", false),
        ],
      }),
    ],
    [trigger("Show", "Boats_HireDays", rule("Boats_BoatHire", "Yes"))],
  );
  const covers = page(
    "PageCovers",
    "Covers and history",
    [
      question("StartDate", "Start date of the cover", "InceptionDate"),
      question("PublicLimit", "Limit for public liability", "DropDown", true, ["£1,000,000", "£2,000,000", "£5,000,000"]),
      question("EmployersCover", "Is employers' liability needed?", "YesNo"),
      question("RepairWarranty", "Is there a warranty on repair work?", "YesNo"),
      question("WageRoll", "Wages in the last financial year", "Money"),
      question("StockCover", "Is cover needed for stock?", "YesNo"),
      question("StockValue", "Value of the stock", "Money"),
      question("Declined", "Did an insurer decline the business before?", "YesNo"),
      question("DeclinedWhy", "Why did the insurer decline it?", "TextArea"),
      question("HadLosses", "Were there losses in the last five years?", "YesNo"),
      newTable({
        formName: "Losses", text: "Losses", controlType: "TableControl", required: false, linkText: "Add a loss", rowLimit: 20,
        columns: [
          column("LossDate", "Date of the loss", "DatePicker"),
          column("LossCause", "Cause of the loss", "DropDown", true, ["Fire", "Theft", "Storm", "Collision", "Other"]),
          column("LossOther", "Details of the other cause", "Text", false),
          column("LossAmount", "Amount paid", "Money"),
          column("LossOpen", "Is the claim open?", "YesNo"),
        ],
      }),
    ],
    [
      // A condition on a question of another section.
      trigger("Show", "RepairWarranty", rule("YardUse", "Repair")),
      // The build has no condition with "and".
      trigger("Show", "WageRoll", rule("EmployersCover", "Yes"), rule("HotWork", "Yes")),
      // Assist writes an answer with a digit in this form (textTest in spec-conditions.ts).
      trigger("Show", "StockCover", rule("PublicLimit", "^£5,000,000$", "REGEX")),
      trigger("Show", "StockValue", rule("StockCover", "Yes")),
      trigger("Show", "DeclinedWhy", rule("Declined", "Yes")),
      trigger("Show", "Losses", rule("HadLosses", "Yes")),
      trigger("Show", "Losses_LossOther", rule("Losses_LossCause", "Other")),
    ],
  );
  const client = page("PageClient", "The client", [
    name,
    question("ContactName", "Name of the contact", "Client.ContactName"),
    question("ContactEmail", "Email address of the contact", "Client.Email"),
    question("ContactPhone", "Telephone number of the contact", "Client.Phone"),
    question("LegalForm", "Legal form", "DropDown", true, ["Sole trader", "Partnership", "Limited company"]),
    question("CompanyNumber", "Company registration number", "Text"),
    question("Started", "Date when the business started", "DatePicker"),
    question("Consent", "The client agrees to the use of the data", "CheckBox"),
  ], [trigger("Show", "CompanyNumber", rule("LegalForm", "Limited company"))]);
  const own = base.questionPages.filter(({ isCalculationPage, isUnwritingPage }) => isCalculationPage || isUnwritingPage);
  return { ...base, questionPages: [client, yard, fleet, covers, ...own], riskGroups: valid.riskGroups };
}

export function roundTripFacts(given: QuestionSet = roundTripSet()): SchemeFacts {
  const set = ok(given as unknown);
  const none = ok({ items: [], reported: 0 });
  return schemeFacts(
    readsWith({ scheme: { schemeId: 40035, name: "Synthetic boat yards", version: "saved" }, questionSet: set, publishedSet: set, rules: ok([]), endorsements: none, documents: none, ratings: ok([]), ratingRecords: new Map(), insurers: ok([]) }),
    (html) => html,
  );
}
