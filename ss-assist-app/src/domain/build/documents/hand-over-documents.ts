import { TEMPLATE_TEXT, templateWordings } from "../../bundle/template-text";
import { templateRecord } from "../../bundle/templates";
import type { BundleRecord } from "../../bundle/types";
import type { QuestionSet } from "../../question-set/types";
import type { AddPart } from "../built-parts";
import { documentRules } from "../rules/record";
import { checkFile } from "./check";
import { WITH_REFERRAL, type RuleCaseType } from "./production";
import type { DocumentsReview } from "./review";
import { writeDocument } from "./write";

// What the review of the documents gives to the hand over: a template for each document, and the rules that make it. A template does not come
// by itself. The rule names it by its name, so each name must be different.
//
// The file holds the system ids of the questions, and a new scheme keeps them. No token of the file has an id that Publish gives, because
// the import writes the templates before it. checkFile compares the file with the final set, because SchemeServe prints an empty text for
// a wrong system id and gives no error.
//
// Only a fault of a file or of a name blocks. A text that a person must still write is a note, and so is an open decision: the document says
// "Wording needed", and the import names each place.

const many = (count: number, one: string, more: string) => `${count} ${count === 1 ? one : more}`;
const list = new Intl.ListFormat("en-GB");
// DTA/Models/DocumentTemplate.cs:65
const MAX_NAME = 200;

export const DOCUMENTS_HAND_OVER_TEXT = {
  none: "You left out the two documents. The bundle has no document.",
  made: (name: string, statuses: readonly string[], recordType: RuleCaseType) => `SchemeServe makes "${name}" at ${list.format(statuses)}, for ${recordType === "All" ? "each type of case" : `the type "${recordType}" only`}. It sends no email. Another rule that sends an email with documents at the same status can send this document too.`,
  noRule: (name: string) => `The bundle has "${name}", but no rule makes it. A person can add it to a case in SchemeServe.`,
  never: "SchemeServe makes no document while a case has a referral or no insurer. A premium of zero gives no document either, but an adjustment does.",
  also: "At the status Declined or Cancelled, SchemeServe can make the document while the case has a referral.",
  noLogo: "The documents print no logo and no standard header.",
  unclear: (name: string, text: string) => `Assist did not understand when to make "${name}": "${text}". It uses its default. Decide in the review of the documents.`,
  open: (count: number) => `${many(count, "item of the specification for the documents needs", "items of the specification for the documents need")} a decision. The documents do not have all of ${count === 1 ? "it" : "them"}.`,
  uncertain: (count: number) => `You did not check ${many(count, "match", "matches")} of the documents. Only some words are the same.`,
  sameName: (name: string) => `The two documents have the name "${name}". A rule finds a document by its name. Change one name.`,
  longName: (length: number) => `The name of a document has ${length} characters, and SchemeServe takes ${MAX_NAME}. Make the name shorter.`,
  fault: (name: string, sources: readonly string[]) => `Assist cannot use the document "${name}", because the question set does not agree with it: ${sources.join(", ")}. Build the documents again, or leave this one out.`,
  later: (texts: readonly string[]) => `${many(texts.length, "question", "questions")} came after the review of the documents, and no document has ${texts.length === 1 ? "it" : "them"}: ${texts.join(", ")}.`,
} as const;

const questionsOf = ({ questionPages }: QuestionSet) => questionPages.flatMap(({ questions }) => questions);

// The settings of the real templates that only rules use. A null limit is each type and status, and a null generation is no other way to
// make the document. attachToEmail does not stop an email: SchemeServe gives an email with documents each document of that status change.
function templateOf(id: number, name: string, html: string): BundleRecord {
  const record = templateRecord({
    documentTemplateId: id,
    record: { schemeId: 0, insurerId: 0, name, standardHeader: false, standardFooter: false, useWatermark: false, landscape: false, pageNumbers: true, topMargin: null, bottomMargin: null, leftMargin: null, rightMargin: null, pageNumberMargin: null, orderBy: 0, enabled: true, attachToEmail: false, limitedToType: null, limitedToStatus: null, type: "QSD", generationType: null, generationStatus: null },
    file: { fileExtension: "qsd", bytes: new TextEncoder().encode(html) },
  });
  // The bundle gives the scheme its id (withSchemeId in rules/record.ts).
  return { ...record, sourceIds: [...record.sourceIds, { path: "schemeId", idKind: "scheme", sourceId: 0 }] };
}

// reviewed is the set of the review. withParts gives the choice of the person to import with no rules.
export function documentsPart({ review, set: reviewed }: { review: DocumentsReview; set: QuestionSet }): AddPart {
  return ({ set, parts, withoutRules }) => {
    const documents = (["statement", "schedule"] as const).flatMap((kind, index) => {
      const { layout, isOut, times } = review.documents[kind];
      if (isOut) return [];
      const html = writeDocument(layout);
      return [{ kind, name: layout.title, times, faults: checkFile(html, set), record: templateOf(index + 1, layout.title, html) }];
    });
    if (documents.length === 0) return { notes: [DOCUMENTS_HAND_OVER_TEXT.none] };

    const making = documents.flatMap(({ name, times, record }) => (withoutRules ? [] : times.statuses.map((status) => ({ name, status, recordType: times.recordType, template: record.unit.sourceId }))));
    const rules = documentRules(making, parts.rules.map(({ record }) => record)).map(({ record }, index) => ({ record, endorsements: [], templates: making.slice(index, index + 1).map(({ template }) => template) }));

    const [first, second] = documents;
    // The comparison of SQL Server has no regard to case.
    const isSame = second !== undefined && first?.name.toLowerCase() === second.name.toLowerCase();
    const known = new Set(questionsOf(reviewed).map(({ formName }) => formName));
    const later = questionsOf(set).filter(({ formName }) => !known.has(formName)).map(({ text, formName }) => text?.trim() || (formName ?? ""));
    const own = review.items.filter(({ document }) => !review.documents[document].isOut);
    const open = own.filter(({ state, reason }) => state === "needs-decision" && reason !== "wording" && reason !== "times").length;
    const uncertain = own.filter(({ state, isCertain }) => state === "built" && !isCertain).length;
    return {
      parts: { templates: documents.map(({ record }) => record), rules },
      reasons: [
        ...documents.filter(({ faults }) => faults.length > 0).map(({ name, faults }) => DOCUMENTS_HAND_OVER_TEXT.fault(name, [...new Set(faults.map(({ source }) => source))])),
        ...documents.filter(({ name }) => name.length > MAX_NAME).map(({ name }) => DOCUMENTS_HAND_OVER_TEXT.longName(name.length)),
        ...(isSame ? [DOCUMENTS_HAND_OVER_TEXT.sameName(second.name)] : []),
      ],
      notes: [
        ...documents.map(({ name, times }) => (withoutRules || times.statuses.length === 0 ? DOCUMENTS_HAND_OVER_TEXT.noRule(name) : DOCUMENTS_HAND_OVER_TEXT.made(name, times.statuses, times.recordType))),
        ...(rules.length === 0 ? [] : [DOCUMENTS_HAND_OVER_TEXT.never]),
        ...(making.some(({ status }) => WITH_REFERRAL.has(status)) ? [DOCUMENTS_HAND_OVER_TEXT.also] : []),
        ...own.filter(({ reason }) => reason === "times").map(({ document, text }) => DOCUMENTS_HAND_OVER_TEXT.unclear(review.documents[document].layout.title, text)),
        DOCUMENTS_HAND_OVER_TEXT.noLogo,
        ...documents.flatMap(({ name, record }) => {
          const places = templateWordings(record);
          return places.length === 0 ? [] : [TEMPLATE_TEXT.wording(name, places)];
        }),
        ...(open === 0 ? [] : [DOCUMENTS_HAND_OVER_TEXT.open(open)]),
        ...(uncertain === 0 ? [] : [DOCUMENTS_HAND_OVER_TEXT.uncertain(uncertain)]),
        ...(later.length === 0 ? [] : [DOCUMENTS_HAND_OVER_TEXT.later(later)]),
      ],
    };
  };
}
