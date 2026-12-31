import { SUFFIX_NO_CASE } from "../change/system-id-references";
import { templateFileOf } from "./templates";
import type { BundleRecord } from "./types";
import { WORDING_NEEDED } from "./wording-needed";

// The text of a QSD template in a bundle. SchemeServe takes each file and prints what is in it, so the import must name these before Confirm:
// - A place with no wording. Its text starts with "Wording needed", and the document prints that.
// - A question that gets another name on the target. The import does not change the file, and the document then prints an empty text.

function htmlOf({ unit, body }: BundleRecord): string {
  if (unit.kind !== "template" || typeof body !== "object" || body === null || (body as { type?: unknown }).type !== "QSD") return "";
  const file = templateFileOf(body as Record<string, unknown>, "");
  return file.ok ? new TextDecoder().decode(file.bytes) : "";
}

const SIGNS: Readonly<Record<string, string>> = { "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#91;": "[", "&#93;": "]", "&#35;": "#", "&amp;": "&" };
const plainText = (html: string) => html.replace(/<[^>]*>/g, " ").replace(/&(?:lt|gt|quot|amp|#91|#93|#35);/g, (sign) => SIGNS[sign] ?? sign).replace(/\s+/g, " ").trim();

export type WordingPlace = { section: string; subject: string };

// The places with no wording, in the order of the file. section is the heading above the place, or "" with none.
export function templateWordings(record: BundleRecord): WordingPlace[] {
  const places: WordingPlace[] = [];
  let section = "";
  for (const [, heading, subject] of htmlOf(record).matchAll(new RegExp(`<h2[^>]*>(.*?)</h2>|${WORDING_NEEDED}: ([^<]*)`, "gs"))) {
    if (subject === undefined) section = plainText(heading ?? "");
    else places.push({ section, subject: plainText(subject) });
  }
  return places;
}

// The names that a file prints: the name in "[...]" or in the field of a block. "[Policy_Limit_Cover]" and "[Underwriting.Memorandum.Limit]"
// name Limit too. SchemeServe has no regard to case here.
function namesIn(html: string): string[] {
  const fields = [...html.matchAll(/\[GroupBy\s+Field=["']([^"']+)["']/gi)].map(([, name = ""]) => name);
  const tokens = [...html.matchAll(/\[([^[\]]+)\]/g)].map(([, token = ""]) => (token.split(".").at(-1) ?? "").replace(/^Policy_/i, ""));
  return [...new Set([...fields, ...tokens])].map((name) => name.toLowerCase());
}

// The names of questions that a text prints. "[Limit_Old]" is another question, and "[Limit_Value]" is not, so the text after the name must be a
// suffix that SchemeServe knows.
export function printedNames(html: string, names: readonly string[]): string[] {
  const printed = names.length === 0 ? [] : namesIn(html);
  const isOf = (text: string, name: string) => text.startsWith(name) && (text.length === name.length || /^_RowNumber$/i.test(text.slice(name.length)) || SUFFIX_NO_CASE.test(text.slice(name.length)));
  return names.filter((name) => printed.some((text) => isOf(text, name.toLowerCase())));
}

// The old names that the file prints. renames has the new name of each question by its old name.
export const renamedInTemplate = (record: BundleRecord, renames: Readonly<Record<string, string>>): string[] => printedNames(htmlOf(record), Object.keys(renames));

const placesText = (places: readonly WordingPlace[]) => places.map(({ section, subject }) => (section === "" || section === subject ? subject : `${section}: ${subject}`)).join("; ");

export const TEMPLATE_TEXT = {
  wording: (name: string, places: readonly WordingPlace[]) => `The document "${name}" has "${WORDING_NEEDED}" in ${places.length === 1 ? "1 place" : `${places.length} places`}, and it prints that text: ${placesText(places).replace(/\.$/, "")}. Write the full text before you use the scheme.`,
  sameName: (name: string, schemeId: number) => `Scheme ${schemeId} already has a document with the name "${name}". A rule finds a document by its name, so SchemeServe can make the old one. Switch off the old document in SchemeServe, or give the new one another name and make the bundle again.`,
  leftOutRule: (name: string, status: string | undefined) => `It makes the document "${name}"${status === undefined ? "" : ` at ${status}`}, so that document does not come by itself then, unless another rule makes it.`,
  renamed: (name: string, questions: readonly string[]) => `The document "${name}" prints ${questions.join(", ")}, and this import gives ${questions.length === 1 ? "that question" : "those questions"} another system id. Assist does not change the file, so the document prints an empty text there. Change the file in SchemeServe.`,
} as const;
