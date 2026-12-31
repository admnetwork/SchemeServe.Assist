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

// The old names that the file prints. renames has the new name of each question by its old name.
export function renamedInTemplate(record: BundleRecord, renames: Readonly<Record<string, string>>): string[] {
  const names = Object.keys(renames);
  const html = names.length === 0 ? "" : htmlOf(record);
  return names.filter((name) => ["[", '"'].some((start) => html.split(`${start}${name}`).slice(1).some((after) => /^[_\]"]/.test(after))));
}

const placesText = (places: readonly WordingPlace[]) => places.map(({ section, subject }) => (section === "" || section === subject ? subject : `${section}: ${subject}`)).join("; ");

export const TEMPLATE_TEXT = {
  wording: (name: string, places: readonly WordingPlace[]) => `The document "${name}" has "${WORDING_NEEDED}" in ${places.length === 1 ? "1 place" : `${places.length} places`}, and it prints that text: ${placesText(places)}. Write the full text before you use the scheme.`,
  renamed: (name: string, questions: readonly string[]) => `The document "${name}" prints ${questions.join(", ")}, and this import gives ${questions.length === 1 ? "that question" : "those questions"} another system id. Assist does not change the file, so the document prints an empty text there. Change the file in SchemeServe.`,
} as const;
