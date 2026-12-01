import { parseControlType } from "../question-set/control-types";
import type { QuestionSet } from "../question-set/types";
import type { QuoteAnswer } from "./quote-answers";

// The client that Core creates for a new quote with no ClientId (slice 5 Task 20). Source: ../SchemeServe.Core, QA is
// SchemeServe.QuoteApi. Core calls GenerateClientFromAnswers (QA/BLL/CaseRecordCreationService.cs:652, :1130-1236).
// This copies it:
// - ForEachQuestion (:1534-1546) visits each question of each page in order. Child questions are not visited.
// - Only a control type that starts with "Client." counts. StartsWith is case-sensitive there (:1148). The type then
//   parses with no regard to case (QuestionControlType.Parse).
// - A later question of the same type replaces each field that an earlier one set, also with null for no answer. The
//   date of birth is the exception: Core sets it only when TryParse succeeds, so an empty or invalid later answer keeps
//   the earlier date.
// - The name rule (:1170-1222): a Client.ContactName question gives "Title Firstname Surname", also with no answer, and
//   Core then never uses the company name. With no contact name question, the name is the last company name answer
//   that was not empty, or else TEMP.
// - A date of birth parses with DateTime.TryParse and the server culture (:1178-1184).
// - The email goes to the client by a second call (:1226-1234). It is not a field of the client.
// The answer names are those of GetQuestionName (:2118-2143). Core matches an answer name with no regard to case
// (QuoteApi/Models/Answers.cs:43-68). The values stay in memory, never in browser storage or a log line.

export type ProposedClient = {
  name: string;
  title: string | null;
  firstname: string | null;
  surname: string | null;
  address1: string | null;
  address2: string | null;
  townCity: string | null;
  county: string | null;
  postcode: string | null;
  businessDescription: string | null;
  phoneNo: string | null;
  mobileNumber: string | null;
  // yyyy-MM-dd, or null.
  dateOfBirth: string | null;
  email: string | null;
};

export type ProposedClientField = keyof ProposedClient;

// client-temp: Core names the client TEMP. client-blank-name: the name holds only spaces.
export type ProposedClientIssue = "client-temp" | "client-blank-name";

export type ProposedClientResult = {
  client: ProposedClient;
  issue: ProposedClientIssue | null;
  notes: string[];
  // True when the date of birth answer is in a form that the server culture reads. Assist then cannot say what Core
  // stores, so the card shows no date and the read-back does not compare it.
  dateOfBirthUnsure: boolean;
  // Where the name came from: a Client.ContactName question, a Client.CompanyName answer, or none (TEMP).
  nameFrom: "contact" | "company" | "none";
};

export const PROPOSED_CLIENT_TEXT = {
  cardLabel: "New client",
  fields: {
    name: "Name",
    title: "Title",
    firstname: "First name",
    surname: "Surname",
    address1: "Address line 1",
    address2: "Address line 2",
    townCity: "Town or city",
    county: "County",
    postcode: "Postcode",
    businessDescription: "Business description",
    phoneNo: "Phone",
    mobileNumber: "Mobile",
    dateOfBirth: "Date of birth",
    email: "Email",
  } satisfies Record<ProposedClientField, string>,
  contactNotCompany: "The platform names the client by the contact name, not by the company name.",
  dateOfBirthUnsure: (value: string) =>
    `The platform reads the date of birth "${value}" with the culture of its server, so Assist cannot say which date it stores.`,
  tempTitle: "Pick a client, or answer the client name",
  tempReason: "No answer gives the client a name, so the platform would create a client named TEMP.",
  blankTitle: "Pick a client, or answer the contact name",
  blankReason: "The contact name question has no answer, so the platform would create a client with a blank name.",
  blankCompanyTitle: "Pick a client, or answer the company name",
  blankCompanyReason: "The company name holds only spaces, so the platform would create a client with a blank name.",
  differs: (field: string) => `The platform made the client differently: ${field}`,
  notRead: "Assist could not read the new client again.",
} as const;

// The fields in the order of the card.
export const PROPOSED_CLIENT_FIELDS: readonly ProposedClientField[] = Object.keys(PROPOSED_CLIENT_TEXT.fields) as ProposedClientField[];

// GetQuestionName (:2118-2143) with no row. A child that starts with "<parent>_" or "<parent>$", with no regard to case,
// is the name as it is. Otherwise the name is "<parent>_<child>".
export function questionName(parent: string, child: string): string {
  const lower = child.toLowerCase();
  const prefix = parent.toLowerCase();
  if (lower.startsWith(`${prefix}_`) || lower.startsWith(`${prefix}$`)) return child;
  return `${parent}_${child}`;
}

// DateTime.TryParse for the form that gives one sure result in every culture: yyyy-MM-dd, with an optional time.
// sure: a valid date with no time or a time in range, or a text that no culture reads (empty, an invalid yyyy-MM-dd
// date, or no digit and no month name).
// unsure: any other text, which the server culture may read. A time with an hour, a minute, or a second out of range is
// unsure too. TryParse refuses it, but code here does not prove each culture.
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,7})?)?)?$/;
const MONTH_NAMES = /jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec/i;

type ReadDate = { kind: "date"; value: string } | { kind: "none" } | { kind: "unsure" };

function readDate(text: string | null): ReadDate {
  const value = text?.trim() ?? "";
  if (value === "") return { kind: "none" };
  const match = ISO_DATE.exec(value);
  if (match === null) return /\d/.test(value) || MONTH_NAMES.test(value) ? { kind: "unsure" } : { kind: "none" };
  const [year, month, day] = match.slice(1, 4).map(Number) as [number, number, number];
  const [hour, minute, second] = match.slice(4, 7).map((part) => Number(part ?? "0")) as [number, number, number];
  if (hour > 23 || minute > 59 || second > 59) return { kind: "unsure" };
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  const valid = year > 0 && date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
  return valid ? { kind: "date", value: `${match[1]}-${match[2]}-${match[3]}` } : { kind: "none" };
}

// The client that Core would create from these answers, the issue that blocks Confirm with no pick, and the notes.
export function proposedClient(set: QuestionSet, answers: readonly QuoteAnswer[]): ProposedClientResult {
  const byName = new Map<string, string>();
  for (const answer of answers) {
    const key = answer.questionName.toLowerCase();
    if (!byName.has(key)) byName.set(key, answer.value);
  }
  const value = (name: string): string | null => byName.get(name.toLowerCase()) ?? null;

  const client: ProposedClient = {
    name: "",
    title: null,
    firstname: null,
    surname: null,
    address1: null,
    address2: null,
    townCity: null,
    county: null,
    postcode: null,
    businessDescription: null,
    phoneNo: null,
    mobileNumber: null,
    dateOfBirth: null,
    email: null,
  };
  let nameSet = false;
  let useCompanyName = true;
  let companyName: string | null = null;
  let companyAnswered = false;
  let dateOfBirth: ReadDate = { kind: "none" };
  let dateOfBirthText = "";
  const notes: string[] = [];

  for (const page of set.questionPages) {
    for (const question of page.questions) {
      if (!question.controlType.startsWith("Client.")) continue;
      const type = parseControlType(question.controlType);
      // A null FormName gives "_<child>" in GetQuestionName, and an answer name of "" otherwise.
      const form = question.formName ?? "";
      const part = (child: string) => value(questionName(form, child));
      switch (type) {
        case "Client.Address":
          client.address1 = part("AddressLine1");
          client.address2 = part("AddressLine2");
          client.townCity = part("TownCity");
          client.county = part("County");
          client.postcode = part("Postcode");
          break;
        case "Client.AddressNoPostCode":
          client.address1 = part("AddressLine1");
          client.address2 = part("AddressLine2");
          client.townCity = part("TownCity");
          client.county = part("County");
          break;
        case "Client.BusinessDescription":
          client.businessDescription = value(form);
          break;
        case "Client.ContactName":
          client.title = part("Title");
          client.firstname = part("Firstname");
          client.surname = part("Surname");
          client.name = `${client.title ?? ""} ${client.firstname ?? ""} ${client.surname ?? ""}`;
          nameSet = true;
          useCompanyName = false;
          break;
        case "Client.DOB": {
          // Core sets the date only when TryParse succeeds (:1178-1184). An answer that no culture reads keeps it.
          const text = value(form)?.trim() ?? "";
          const read = readDate(text);
          if (read.kind !== "none") {
            dateOfBirth = read;
            dateOfBirthText = text;
          }
          break;
        }
        case "Client.Email":
        case "Client.EmailAndPassword":
          client.email = part("Email");
          break;
        case "Client.MobilePhone":
          client.mobileNumber = value(form);
          break;
        case "Client.Phone":
          client.phoneNo = value(form);
          break;
        case "Client.CompanyName": {
          const answer = value(form);
          if (answer !== null && answer !== "") companyAnswered = true;
          // Only a contact name sets the name in the loop, and it is never empty or TEMP.
          if (!nameSet) companyName = answer;
          break;
        }
        default:
          break;
      }
    }
  }

  if (useCompanyName) client.name = companyName !== null && companyName !== "" ? companyName : "TEMP";
  if (client.email === "") client.email = null;
  if (dateOfBirth.kind === "date") client.dateOfBirth = dateOfBirth.value;
  const dateOfBirthUnsure = dateOfBirth.kind === "unsure";
  if (dateOfBirthUnsure) notes.push(PROPOSED_CLIENT_TEXT.dateOfBirthUnsure(dateOfBirthText));
  if (!useCompanyName && companyAnswered) notes.unshift(PROPOSED_CLIENT_TEXT.contactNotCompany);

  let issue: ProposedClientIssue | null = null;
  if (useCompanyName && client.name === "TEMP") issue = "client-temp";
  else if (client.name.trim() === "") issue = "client-blank-name";
  const nameFrom = !useCompanyName ? "contact" : companyName !== null && companyName !== "" ? "company" : "none";
  return { client, issue, notes, dateOfBirthUnsure, nameFrom };
}

// True when the field shows on the card: a value that is not only spaces.
export function hasValue(text: string | null): text is string {
  return text !== null && text.trim() !== "";
}
