import type { ReactNode, RefObject } from "react";
import { feedbackFileName } from "./feedback";
import { FormPanel, useFormButton, warningId, type FormControl } from "./FormPanel";

// "Give feedback" (slice 13 Task 23, first part). A button in the line below the message box opens a panel with a comment box.
// The person downloads or copies the report, and sends it. Assist sends it nowhere.

export type FeedbackControl = FormControl & {
  comment: string;
  setComment: (comment: string) => void;
  // The report as it is now.
  report: (at: Date) => string;
};

const TEXT = {
  title: "Give feedback",
  comment: "Your comment",
  placeholder: "What did you want, what happened, and what did you expect?",
  warning: "The file has your comment and the whole conversation. It can hold client details, also with \"Hide personal data\". Read it before you send it.",
} as const;

// The panel, and the button for the line below the message box. Both are empty when the page has no chat.
export function useFeedbackPanel(control: FeedbackControl | undefined, input: RefObject<HTMLTextAreaElement>): { panel: ReactNode; button: ReactNode } {
  const { id, takesFocus, button } = useFormButton(control, TEXT.title);
  return {
    button,
    panel: control?.open && (
      <FormPanel id={id} title={TEXT.title} input={input} takesFocus={takesFocus} warning={TEXT.warning} fileName={feedbackFileName} text={control.report} edited={control.comment}>
        <textarea
          className="feedback__comment"
          aria-label={TEXT.comment}
          aria-describedby={warningId(id)}
          rows={3}
          placeholder={TEXT.placeholder}
          value={control.comment}
          onChange={(event) => control.setComment(event.target.value)}
        />
      </FormPanel>
    ),
  };
}
