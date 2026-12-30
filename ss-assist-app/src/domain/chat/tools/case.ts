import { answerNames, answerRows } from "../../case/answers";
import { REFERRED_NO_READABLE_REASON } from "../../case/referrals";
import { parseControlType } from "../../question-set/control-types";
import type { ParseIssue } from "../../question-set/parse";
import { buildNameIndex } from "../../question-set/names";
import { parseQuestionSet } from "../../question-set/parse";
import type { QuestionSet } from "../../question-set/types";
import { isOnlyTitle } from "../../privacy/known-values";
import type { RecordField } from "../../rule-test/record-fields";
import { choiceQuestionNames } from "../../rules/question-text";
import { counted, pageFrom } from "../index-text";
import { sourceText } from "../source-text";
import { readArgs, type CaseData, type ChatPorts, type ChatState, type ChatTool, type Personal, type ToolFailure } from "../tool";
import { isPlain, safeAnswer, safeLines } from "../withheld";
import { endsSession, failed, failureText, FROM_SCHEMA, optionalNumber, pastEnd, readLine } from "./common";

// The tools that read the open case (slice 13 Task 14). The page has the case in memory. A tool reads only the Published
// question set of the scheme of the case, for the texts of the questions and to find the personal data.
// runCall refuses the call when the person does not share the case.

// The parts that read_case leaves out, as the note to the model names them.
export const CASE_LEFT_OUT = {
  parts: "the client record, the documents, the notes of the case record, and the diary",
  people: "the ids of the client, the agent, the accounts, the site, and the users, and the IP addresses",
  scheme: "the ids of the scheme and the question set",
  groups: "the risk groups and the tags",
  language: "the language setting",
} as const;

type Use = "shown" | keyof typeof CASE_LEFT_OUT;

// The use of each field of the record. A new field does not compile here until it has a use.
export const RECORD_USE = {
  ...{ CaseId: "shown", CaseRecordId: "shown", Status: "shown", Type: "shown", Referred: "shown" },
  ...{ InceptionDate: "shown", ExpiryDate: "shown", RenewalDueDate: "shown", CreatedDate: "shown", ModifiedLastDate: "shown", DeletedDate: "shown" },
  ...{ TotalPremiumNet: "shown", Tax: "shown", PolicyFee: "shown", TotalPremium: "shown", CommissionToAgent: "shown", CommissionFromInsurer: "shown" },
  ...{ ClientId: "people", AgentId: "people", MasterAccountId: "people", SchemeSiteId: "people" },
  ...{ CreatedById: "people", CreatedByIp: "people", ModifiedLastById: "people", ModifiedLastByIp: "people", DeletedById: "people", DeletedByIp: "people" },
  ...{ SchemeId: "scheme", QuestionSetId: "scheme", CaseRecordRiskGroups: "groups", Tags: "groups", LCID: "language" },
} as const satisfies Record<RecordField, Use>;

const SHOWN = (Object.keys(RECORD_USE) as RecordField[]).filter((name) => RECORD_USE[name] === "shown");

type SetRead = { set: QuestionSet } | { set?: undefined; failure: ToolFailure };

async function readSet({ record }: CaseData, { reads }: ChatPorts): Promise<SetRead> {
  const read = await reads.getQuestionSet(record.schemeId, "published");
  if (!read.ok) return { failure: read };
  const parsed = parseQuestionSet(read.data);
  return parsed.ok ? { set: parsed.set } : { failure: { kind: "bad-json" } };
}

// The personal data that code knows of the case. complete is false when a part was not read, so code can miss a value.
function personalOf({ client, answers }: CaseData, set: QuestionSet | undefined): Personal {
  const detail = client.kind === "read" ? client.detail : null;
  // A record with no client id has no client to read.
  const hasClient = detail !== null || (client.kind === "not-read" && client.clientId === null);
  return {
    complete: hasClient && answers.ok && set !== undefined,
    data: { ...(detail ? { client: detail } : {}), answers: answers.ok ? answers.answers : [], ...(set ? { set } : {}) },
  };
}

const NOT_OPEN = "No case is open.";

// Why no tool can read the case now. An empty text when one can.
export const caseBlocked = ({ openCase, openingCase }: ChatState): string => (openCase ? "" : openingCase === undefined ? NOT_OPEN : "A case opens now. Wait until it is open.");

function referralsOf({ referrals }: CaseData): { list: { reason: string | null; authorityLevel: number }[] | null; note: string } {
  if (referrals === null) return { list: null, note: "" };
  const { reasons } = referrals;
  if (reasons.kind === "not-read") return { list: null, note: " Assist could not read the referrals." };
  if (reasons.kind === "referred-no-readable-reason") return { list: [], note: ` ${REFERRED_NO_READABLE_REASON}` };
  if (reasons.kind === "not-referred") return { list: [], note: " The latest record is not referred." };
  return {
    list: reasons.referrals.map(({ reason, referralAuthLevel }) => ({ reason: reason === null ? null : safeLines(reason.split("\n")).lines.join("\n"), authorityLevel: referralAuthLevel })),
    note: reasons.notRead > 0 ? ` Assist could not read ${counted(reasons.notRead, "more referral")}.` : "",
  };
}

export const readCase: ChatTool<Record<string, never>> = {
  name: "read_case",
  class: "read",
  source: "case",
  description:
    "Read the open case: the status, the type, the dates, and the premium of the latest record, the history of its records, and the reasons of its referrals. It takes no argument. Use read_case_answers for the answers.",
  help: "Reads the status, the dates, the premium, the history, and the referrals of the open case.",
  schema: { type: "object", properties: {}, required: [], additionalProperties: false },
  parse(value) {
    const read = readArgs(value, []);
    return read.ok ? { ok: true, args: {} } : read;
  },
  blocked: caseBlocked,
  async run(_args, state, ports) {
    const { openCase, environment, scheme, shares } = state;
    if (!openCase) return failed(NOT_OPEN, { kind: "not-opened" });
    const read = await readSet(openCase, ports);
    if (!read.set && endsSession(read.failure)) return failed("Assist could not read the question set of the case.", read.failure);
    const { record, history, caseId } = openCase;
    const referrals = referralsOf(openCase);
    const rows = history?.page?.items ?? null;
    return {
      state: "done",
      text: sourceText({
        source: "the open case",
        environment,
        note: [
          "record is the latest record of the case. records is its history, with the newest record first. referrals has the open referrals of the latest record. A part that is null was not read.",
          `The result leaves out ${Object.values(CASE_LEFT_OUT).join("; ")}. If the person asks about such a part, say that you did not read it. An answer to a question with the word notes, such as proposal notes, is not one of them. read_case_answers gives it.${referrals.note}`,
          ...openCase.notRead,
        ].join(" "),
        data: {
          caseId,
          // The person can share the case and not the scheme.
          ...(scheme && shares?.scheme !== 0 ? { onOpenScheme: record.schemeId === scheme.schemeId } : {}),
          record: Object.fromEntries(SHOWN.map((name) => [name, record.values[name]])),
          records:
            rows?.map(({ caseRecordId, type, status, inceptionDate, expiryDate, createdDate, totalPremium, referred }) => ({ caseRecordId, type, status, inceptionDate, expiryDate, createdDate, totalPremium, referred })) ??
            null,
          referrals: referrals.list,
        },
      }),
      line: `Read case ${caseId}`,
      personal: personalOf(openCase, read.set),
    };
  },
};

const ROW = /_Row#\d+$/i;

// The parts that Core makes for each name question and name column, by the name in lower case, such as "proposer_title". Only the control
// type proves a part: a plain question can have the name Job_Title.
type NameParts = ReadonlyMap<string, { owner: string; isTitle: boolean }>;
function namePartsOf(set: QuestionSet): NameParts {
  return new Map(
    buildNameIndex(set).entries.flatMap(({ name, owner, suffix, pageIndex, questionIndex, columnIndex }) => {
      if (owner === null) return [];
      const question = set.questionPages[pageIndex]!.questions[questionIndex]!;
      const type = parseControlType((columnIndex === null ? question : question.columns[columnIndex]!).controlType);
      return type === "Client.ContactName" || type === "Standard.ContactName" ? [[name.toLowerCase(), { owner: owner.toLowerCase(), isTitle: suffix === "Title" }] as const] : [];
    }),
  );
}

// The rows that match, and the other parts of the name of each person in them. A name with no title makes the model guess one.
function withWholeNames<T extends { name: string }>(all: readonly T[], parts: NameParts, matches: (row: T) => boolean): (T & { added?: true })[] {
  const personOf = ({ name }: T): string | undefined => {
    const part = parts.get(name.replace(ROW, "").toLowerCase());
    return part && `${part.owner}${ROW.exec(name)?.[0].toLowerCase() ?? ""}`;
  };
  const found = new Set(all.filter(matches));
  const people = new Set([...found].map(personOf));
  return all.flatMap((row): (T & { added?: true })[] => {
    if (found.has(row)) return [row];
    const person = personOf(row);
    return person !== undefined && people.has(person) ? [{ ...row, added: true }] : [];
  });
}

export const readCaseAnswers: ChatTool<{ text?: string; from?: number }> = {
  name: "read_case_answers",
  class: "read",
  source: "case",
  description:
    "Read the answers of the latest record of the open case, each with the text and the name of its question. With text, it gives only the answers that have this text in the question, the name, or the value.",
  help: "Reads the answers of the open case.",
  schema: {
    type: "object",
    properties: { text: { type: "string", description: "A part of a question, a question name, or a value." }, from: FROM_SCHEMA },
    required: [],
    additionalProperties: false,
  },
  parse(value) {
    const read = readArgs(value, ["text", "from"]);
    if (!read.ok) return read;
    const issues: ParseIssue[] = [];
    const from = optionalNumber(read.fields, "from", issues);
    const { text } = read.fields;
    if (text !== undefined && (typeof text !== "string" || text.trim() === "")) issues.push({ path: "$.text", message: "expected a text that is not blank" });
    return issues.length > 0 ? { ok: false, issues } : { ok: true, args: { ...(typeof text === "string" ? { text: text.trim() } : {}), ...(from === undefined ? {} : { from }) } };
  },
  blocked: caseBlocked,
  async run({ text, from = 1 }, { openCase, environment, hide }, ports) {
    if (!openCase) return failed(NOT_OPEN, { kind: "not-opened" });
    if (!openCase.answers.ok) return failed("Assist did not read the answers of the case.", { kind: "not-read" });
    const read = await readSet(openCase, ports);
    const { set } = read;
    if (!set && endsSession(read.failure)) return failed("Assist could not read the question set of the case.", read.failure);
    const choices: ReadonlySet<string> = set ? choiceQuestionNames(set) : new Set();
    const known = set && new Set(buildNameIndex(set).entries.map(({ name }) => name.toLowerCase()));
    const parts: NameParts = set ? namePartsOf(set) : new Map();
    let unknown = 0;
    const all = answerRows(openCase.answers.answers, set ? answerNames(set, ports.plainText) : null).map(({ name, text: question, value, deleted }) => {
      const base = name.replace(ROW, "");
      const about = { name, question: question ?? undefined, deletedRow: deleted || undefined };
      // Code finds personal data by the question. An answer with no question in the set can hold a name that code misses.
      if (known && value !== null && !isPlain(value) && !known.has(base.toLowerCase())) {
        unknown += 1;
        if (hide) return { ...about, notInSet: true };
      }
      // A usual title gets no label, so the model reads it as it is. Any other text there can name a person.
      if (hide && value !== null && parts.get(base.toLowerCase())?.isTitle && !isOnlyTitle(value)) return { ...about, withheld: true };
      const safe = value === null ? null : safeAnswer(name, question, value, choices.has(base));
      if (safe === value) return { ...about, value };
      return { ...about, value: safe ?? undefined, withheld: true };
    });
    const wanted = text?.toLowerCase();
    const found = wanted === undefined ? all : withWholeNames(all, parts, (row) => [row.question, row.name, "value" in row ? row.value : null].some((part) => part?.toLowerCase().includes(wanted)));
    const page = pageFrom(found, from, "answer");
    if (!page) return pastEnd(found.length);
    const personal = personalOf(openCase, set);
    const others = all.length - found.length;
    const { unnamed = 0 } = openCase.answers;
    return {
      state: "done",
      text: sourceText({
        source: "the answers of the open case",
        environment,
        note: [
          ...(unnamed > 0
            ? [
                `This list is not complete. SchemeServe also sent ${counted(unnamed, "answer")} with no question name, and Assist did not read ${unnamed === 1 ? "it" : "them"}.`,
                page.complete ? `The list has ${counted(page.total, "answer")}.` : page.note,
              ]
            : [page.note]),
          ...(wanted === undefined ? [] : [`Only the answers that match the text are in the list. The case has ${counted(all.length, "answer")}.`]),
          ...(others === 0 ? [] : [`${counted(others, "other answer")} of the case ${others === 1 ? "is" : "are"} not in this list. An answer that is absent here can be in the case. Before you say that the case does not have something, or leave a place empty in a draft, read the answers with no text.`]),
          ...(found.some((row) => "added" in row) ? ["added is true for an answer that does not match the text. It is another part of the name of a person who matches."] : []),
          "The answers are those of the latest record. question is the text of the Published question set. deletedRow is true for a table row that the person deleted.",
          // With no such value on the page, the note gives the model no reason to speak of one.
          ...(page.items.some((row) => "withheld" in row) ? ["withheld is true for a value that can be a password, a key, bank details, or a title that is not a usual one."] : []),
          ...(hide && unknown > 0 ? ["notInSet is true for an answer whose question is not in the Published question set. Its value is not in the list."] : []),
          ...(set ? [] : [`Assist could not read the Published question set (${failureText((read as { failure: ToolFailure }).failure)}), so the answers have no question text.`]),
        ].join(" "),
        data: { caseId: openCase.caseId, answers: page.items },
      }),
      line: `${readLine(page, "answer")} of case ${openCase.caseId}`,
      personal: { ...personal, complete: personal.complete && (hide === true || unknown === 0) },
    };
  },
};
