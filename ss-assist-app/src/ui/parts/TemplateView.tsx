import { memo, useState } from "react";
import { readTemplateDocument, TEMPLATE_VIEW_TEXT, templateLabel } from "../../jobs/template-file";
import { FILE_VIEWER_TEXT, ViewButton } from "./FileViewer";
import { useSourceReader } from "./source-reader";

// The View of a document template of SchemeServe (slice 19 Task 27). Nothing reads before the press. The file stays in the React
// state of the button, and it goes at the close.

export type TemplateViewProps = { id: number; name: string | null | undefined };

// A list can have hundreds of templates, so it is a memo. With no reader, such as in a part that has no session, there is no button.
export const TemplateView = memo(function TemplateView({ id, name }: TemplateViewProps) {
  const reader = useSourceReader();
  const [state, setState] = useState<{ reading: true } | { problem: string }>();
  if (reader === null) return null;
  // ViewButton aborts the signal at a later press of any View, and when the button goes. The button stays on, so it keeps the focus.
  const open = async (signal: AbortSignal) => {
    signal.addEventListener("abort", () => setState(undefined), { once: true });
    setState({ reading: true });
    const file = await readTemplateDocument(reader, id, name, signal);
    if (signal.aborted) return undefined;
    setState(typeof file === "string" ? { problem: file } : undefined);
    return typeof file === "string" ? undefined : file;
  };
  return (
    <span className="template-view">
      <ViewButton label={FILE_VIEWER_TEXT.view} name={`${FILE_VIEWER_TEXT.view} ${templateLabel(id, name)}`} file={open} />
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
