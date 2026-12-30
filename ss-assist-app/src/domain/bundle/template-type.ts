import { TEMPLATE_TYPE_EXTENSION } from "./templates";

// The type of a template whose file the template step would refuse. Plan: docs/specs/doing/slice-10-copy-gaps-plan.md,
// Task 13. Spec: docs/specs/doing/slice-10-copy-gaps.md, Part C item 3.
// Core sets the file extension of a template from its type, and the attach refuses a file with another extension, by an
// exact compare (DTA/BLL/DocumentTemplateService.cs:207-213). When the file is a PDF, DOC, or DOCX file under another
// type, the person can set the type to that of the file. The spec offers no change for a QSD file. Otherwise the
// person leaves out the template.

// The types that the person can set, by file extension. The extension of the bundle is the one that Core gave, in
// lower case. An extension in capitals gets no offer, because the step compares it exactly.
const SETTABLE: Readonly<Record<string, string>> = { pdf: "PDF", doc: "DOC", docx: "DOCX" };

export type TemplateTypeChange = { from: string; to: string };

// The change that the person can set for a template body, or undefined. The type must be one that SchemeServe knows,
// and the file extension must be pdf, doc, or docx and differ from the extension of the type.
export function fileTypeChange(body: Record<string, unknown>): TemplateTypeChange | undefined {
  const { type, file } = body;
  if (typeof type !== "string" || !Object.hasOwn(TEMPLATE_TYPE_EXTENSION, type)) return undefined;
  if (typeof file !== "object" || file === null || Array.isArray(file)) return undefined;
  const extension = (file as Record<string, unknown>).fileExtension;
  if (typeof extension !== "string" || !Object.hasOwn(SETTABLE, extension)) return undefined;
  if (extension === TEMPLATE_TYPE_EXTENSION[type]) return undefined;
  return { from: type, to: SETTABLE[extension] };
}

// A copy of the body with the type of its file. The same body when there is no change to offer.
export function withFileType<T extends Record<string, unknown>>(body: T): T {
  const change = fileTypeChange(body);
  return change ? { ...body, type: change.to } : body;
}

export const TEMPLATE_TYPE_TEXT = {
  offer: (to: string) => `You can set the type to ${to}, the type of the file.`,
  plan: (name: string, { from, to }: TemplateTypeChange) => `Import sets the type of template ${name} from ${from} to ${to}, the type of its file.`,
  result: (name: string, { from, to }: TemplateTypeChange) => `Import set the type of template ${name} from ${from} to ${to}, the type of its file.`,
  // An earlier run created the template with the type of its file, and the person then removed the type change.
  targetHas: (name: string, id: number, { from, to }: TemplateTypeChange) =>
    `Template ${name} (id ${id}) on the target already has the type ${to}, the type of its file, from an earlier run of this import. The bundle has the type ${from}. Set the type of ${name} to ${to} again in the proposal, so that Assist attaches the file.`,
} as const;
