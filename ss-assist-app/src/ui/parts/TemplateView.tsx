import { memo, useEffect, useRef, useState } from "react";
import { readTemplate } from "../../client/library";
import { StaleSessionError } from "../../client/session";
import { isUnreadTemplate, UNREAD_TEMPLATE_TEXT, type TemplateRead } from "../../domain/bundle/templates";
import { fileDocument, type FileDocument } from "../../domain/office/file-document";
import { failureReason } from "../text";
import { FILE_VIEWER_TEXT, ViewButton } from "./FileViewer";
import { useSourceReader, type SourceReader } from "./source-reader";

// The View of a document template of SchemeServe (slice 19 Task 27). A press reads the record of the template, and then its file from
// the signed link of that record (src/client/library.ts, readTemplate). Nothing reads before the press. The link stays in that
// function: no result, text, log, or state has it. The file stays in the React state of the button, and it goes at the close.

export const TEMPLATE_VIEW_TEXT = {
  reading: "Assist reads the file.",
  failed: "Assist could not read this template.",
  stale: "Assist could not read this template. The session ended or changed.",
} as const;

// Core knows these types only (DocumentTemplatesApi/Models/DocumentTemplate.cs:44-50). A QSD file is HTML with tokens. Its type is
// plain text, so that no program opens the download as a page.
const TYPES: Readonly<Record<string, string>> = {
  qsd: "text/plain",
  pdf: "application/pdf",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  html: "text/html",
  htm: "text/html",
};

const labelOf = (id: number, name: string | null | undefined): string => name || `template ${id}`;

export function templateDocument(id: number, name: string | null | undefined, { fileExtension, bytes }: TemplateRead["file"]): FileDocument {
  const end = fileExtension.replace(/^\./, "").toLowerCase();
  const label = labelOf(id, name);
  return fileDocument({
    name: label.toLowerCase().endsWith(`.${end}`) ? label : `${label}.${end}`,
    type: TYPES[end] ?? "",
    content: bytes,
    place: "document-template",
  });
}

// The file, the reason that there is none, or undefined when the page no longer needs it.
async function readFile(reader: SourceReader, id: number, name: string | null | undefined, isCurrent: () => boolean): Promise<FileDocument | string | undefined> {
  let result: Awaited<ReturnType<typeof readTemplate>>;
  try {
    result = await readTemplate(reader.api, reader.send, id, reader.environment, isCurrent);
  } catch (error) {
    // The text of another error can hold data, so it does not show.
    return error instanceof StaleSessionError ? TEMPLATE_VIEW_TEXT.stale : TEMPLATE_VIEW_TEXT.failed;
  }
  if (result.ok) return isUnreadTemplate(result.data) ? UNREAD_TEMPLATE_TEXT[result.data] : templateDocument(id, name, result.data.file);
  if (result.kind === "stopped") return undefined;
  if (result.kind === "session-ended" || result.kind === "signed-out") {
    reader.onSessionEnded();
    return undefined;
  }
  return failureReason(TEMPLATE_VIEW_TEXT.failed, result.kind, result.status);
}

export type TemplateViewProps = { id: number; name: string | null | undefined };

// A list can have hundreds of templates, so it is a memo. With no reader, such as in a part that has no session, there is no button.
export const TemplateView = memo(function TemplateView({ id, name }: TemplateViewProps) {
  const reader = useSourceReader();
  const [state, setState] = useState<{ reading: true } | { problem: string }>();
  const isLive = useRef(true);
  const isReading = useRef(false);
  useEffect(() => {
    isLive.current = true;
    return () => {
      isLive.current = false;
    };
  }, []);
  if (reader === null) return null;
  const open = async () => {
    // The button stays on during the read, so that it keeps the focus. A second press does nothing.
    if (isReading.current) return undefined;
    isReading.current = true;
    setState({ reading: true });
    const file = await readFile(reader, id, name, () => isLive.current);
    isReading.current = false;
    if (!isLive.current) return undefined;
    setState(typeof file === "string" ? { problem: file } : undefined);
    return typeof file === "string" ? undefined : file;
  };
  return (
    <span className="template-view">
      <ViewButton label={FILE_VIEWER_TEXT.view} name={`${FILE_VIEWER_TEXT.view} ${labelOf(id, name)}`} file={open} />
      {state && "reading" in state && (
        <span role="status" className="template-view__text">
          {TEMPLATE_VIEW_TEXT.reading}
        </span>
      )}
      {state && "problem" in state && (
        <span role="alert" className="template-view__text">
          {state.problem}
        </span>
      )}
    </span>
  );
});
