import { useState, type ComponentProps, type Ref } from "react";
import type { DocumentQuestion } from "../../domain/build/documents/review";

// The fields of the review of the documents. Each key of the person counts as work at once, so that no leave drops a text with no question.

type Text = { value: string; onText: (text: string) => void };

// The text as the person types it, with its spaces. After the field loses the focus, it shows the text that the document uses.
function useTyped({ value, onText }: Text) {
  const [draft, setDraft] = useState<string | null>(null);
  return {
    value: draft ?? value,
    onChange: (event: { target: { value: string } }) => {
      setDraft(event.target.value);
      onText(event.target.value);
    },
    onBlur: () => setDraft(null),
  };
}

export function TextLine({ value, onText, ...props }: Text & Omit<ComponentProps<"input">, "value" | "onChange" | "onBlur">) {
  return <input {...props} className="input build-input" {...useTyped({ value, onText })} />;
}

export function TextField({ name, input, ...text }: Text & { name: string; input: Ref<HTMLTextAreaElement> }) {
  return <textarea ref={input} className="input document-text" rows={3} aria-label={`Text for the document: ${name}`} placeholder="The words that the client reads" {...useTyped(text)} />;
}

export function QuestionOptions({ likely = [], questions }: { likely?: readonly DocumentQuestion[]; questions: readonly DocumentQuestion[] }) {
  const groups = new Map<string, DocumentQuestion[]>();
  for (const question of questions) {
    const label = question.table === null ? question.page : `${question.page}: ${question.table.heading}`;
    groups.set(label, [...(groups.get(label) ?? []), question]);
  }
  const optionsOf = (of: readonly DocumentQuestion[]) =>
    of.map(({ key, label }) => (
      <option key={key} value={key}>
        {label}
      </option>
    ));
  return (
    <>
      <option value="">Choose a question</option>
      {likely.length > 0 && <optgroup label="Likely">{optionsOf(likely)}</optgroup>}
      {[...groups].map(([label, own]) => (
        <optgroup key={label} label={label}>
          {optionsOf(own)}
        </optgroup>
      ))}
    </>
  );
}
