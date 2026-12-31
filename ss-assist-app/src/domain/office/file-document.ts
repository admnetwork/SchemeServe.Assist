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
  | "import-result"
  | "export-bundle"
  | "import-bundle"
  | "import-map"
  | "rating-files"
  | "rating-upload"
  | "lookup-copy"
  | "notes-file"
  | "usage-report"
  | "document-template"
  | "export-tables"
  | "submission-original";

const LOADED: ReadonlySet<FilePlace> = new Set(["submission", "submission-original", "build-specification", "endorsement-load", "personal-document", "import-bundle", "rating-upload"]);

// True when the person has the file already, so it has no download here.
export const isLoaded = (place: FilePlace): boolean => LOADED.has(place);

// The kind selects the view. "qsd" is a document template of SchemeServe, which is HTML with
// tokens. "other", such as a Word file, has the name, the size, and the type only.
export type FileKind = "markdown" | "csv" | "json" | "pdf" | "qsd" | "html" | "other";

// True for a kind that shows as a page and as source.
export const isPageKind = (kind: FileKind): boolean => kind === "qsd" || kind === "html";

export type FileDocument = Readonly<{ name: string; kind: FileKind; type: string; content: string | Uint8Array; place: FilePlace }>;

const MARKDOWN_TYPE = "text/markdown";

const NAMES: ReadonlyMap<string, FileKind> = new Map([["md", "markdown"], ["markdown", "markdown"], ["csv", "csv"], ["json", "json"], ["pdf", "pdf"], ["qsd", "qsd"], ["html", "html"], ["htm", "html"]]);
const TYPES: ReadonlyMap<string, FileKind> = new Map([[MARKDOWN_TYPE, "markdown"], ["text/csv", "csv"], ["application/json", "json"], ["application/pdf", "pdf"], ["text/html", "html"]]);

export const isMarkdownName = (name: string): boolean => /\.(?:md|markdown)$/i.test(name);

// A known end of the name decides, and then the type.
export const kindOf = (name: string, type: string): FileKind => NAMES.get(/\.([^./]+)$/.exec(name)?.[1]!.toLowerCase() ?? "") ?? TYPES.get(type.split(";")[0]!.trim().toLowerCase()) ?? "other";

// The text of the bytes, with its byte order mark, so that the bytes of the text are the bytes of the file. Undefined when the
// bytes are not UTF-8.
function textOf(bytes: Uint8Array): string | undefined {
  try {
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    return undefined;
  }
}

export function fileDocument({ name, type, content, place }: Omit<FileDocument, "kind">): FileDocument {
  const kind = kindOf(name, type);
  const file = { name, type, place };
  if (kind === "pdf") return { ...file, content, kind: typeof content === "string" ? "other" : kind };
  if (typeof content === "string") return { ...file, content, kind };
  const text = kind === "csv" || kind === "json" || isPageKind(kind) ? textOf(content) : undefined;
  if (text === undefined && isPageKind(kind)) return { ...file, content, kind };
  return text === undefined ? { ...file, content, kind: "other" } : { ...file, content: text, kind };
}

export const markdownDocument = (name: string, text: string, place: FilePlace): FileDocument => fileDocument({ name, type: MARKDOWN_TYPE, content: text, place });

// A text that Assist read, such as a pasted text or the text of a PDF. It shows as Markdown. A text of another kind of file gets the
// name of a Markdown file, because the download has the text and not that file.
export function textDocument(name: string, text: string, place: FilePlace): FileDocument {
  const isText = /\.txt$/i.test(name);
  return { name: isText || isMarkdownName(name) ? name : `${name.replace(/\.[a-z0-9]{1,5}$/i, "")}.md`, kind: "markdown", type: isText ? "text/plain" : MARKDOWN_TYPE, content: text, place };
}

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
