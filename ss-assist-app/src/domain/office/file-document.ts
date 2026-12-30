// The one value that the file viewer takes (slice 19 Task 25). It is pure: no page, no request, and no storage. The text can
// hold personal data, so keep a document in memory only.

// Where Assist makes or loads the file.
export type FilePlace =
  | "export-summary"
  | "build-summary"
  | "endorsement-export"
  | "specification"
  | "build-list"
  | "presentation"
  | "clean-copy"
  | "report"
  | "submission"
  | "build-specification"
  | "endorsement-load"
  | "personal-document"
  | "import-result";

const LOADED: ReadonlySet<FilePlace> = new Set(["submission", "build-specification", "endorsement-load", "personal-document"]);

// True when the person has the file already, so it has no download here.
export const isLoaded = (place: FilePlace): boolean => LOADED.has(place);

// The kind selects the view. "other" has the name, the size, and the type only.
export type FileKind = "markdown" | "other";

export type FileDocument = Readonly<{ name: string; kind: FileKind; type: string; content: string | Uint8Array; place: FilePlace }>;

const MARKDOWN_TYPE = "text/markdown";

export const isMarkdownName = (name: string): boolean => /\.(?:md|markdown)$/i.test(name);

export const kindOf = (name: string, type: string): FileKind => (isMarkdownName(name) || type.split(";")[0]!.trim().toLowerCase() === MARKDOWN_TYPE ? "markdown" : "other");

export function fileDocument({ name, type, content, place }: Omit<FileDocument, "kind">): FileDocument {
  return { name, type, content, place, kind: typeof content === "string" ? kindOf(name, type) : "other" };
}

export const markdownDocument = (name: string, text: string, place: FilePlace): FileDocument => fileDocument({ name, type: MARKDOWN_TYPE, content: text, place });

// The bytes of the download.
export const bytesOf = ({ content }: FileDocument): Uint8Array => (typeof content === "string" ? new TextEncoder().encode(content) : content);

// The most characters of a text that the viewer shows. It is the limit of a submission too, so each submission shows whole.
export const TEXT_LIMIT = 200_000;

// The part of the text that the viewer shows. It ends at the end of a line, or before a character that the limit cuts.
export function firstPart(text: string): string {
  if (text.length <= TEXT_LIMIT) return text;
  const lineEnd = text.lastIndexOf("\n", TEXT_LIMIT - 1) + 1;
  if (lineEnd > TEXT_LIMIT / 2) return text.slice(0, lineEnd);
  const isPair = /[\ud800-\udbff]/.test(text[TEXT_LIMIT - 1]!);
  return text.slice(0, isPair ? TEXT_LIMIT - 1 : TEXT_LIMIT);
}
