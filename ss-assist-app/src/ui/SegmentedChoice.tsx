import { useId, type KeyboardEvent } from "react";

// A small switch with a few choices side by side. Each choice is a radio button, so the arrow keys and a screen reader
// work as for any radio group.
type SegmentedChoiceProps<T extends string> = {
  // The name of the group, for a screen reader.
  name: string;
  choices: readonly { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  // More about the choice, for a screen reader and as the tooltip.
  hint: string;
};

// Enter on a radio button or a checkbox submits the form around it, and a kept draft then goes out. Only the message box and Send send.
export function keepDraft(event: KeyboardEvent) {
  if (event.key === "Enter" && event.target instanceof HTMLInputElement) event.preventDefault();
}

export function SegmentedChoice<T extends string>({ name, choices, value, onChange, hint }: SegmentedChoiceProps<T>) {
  const id = useId();
  return (
    <fieldset className="segmented" aria-describedby={`${id}-hint`} title={hint} onKeyDown={keepDraft}>
      <legend className="visually-hidden">{name}</legend>
      {choices.map((choice) => (
        <label key={choice.value} className="segmented__choice">
          <input type="radio" name={id} checked={choice.value === value} onChange={() => onChange(choice.value)} />
          <span>{choice.label}</span>
        </label>
      ))}
      <span id={`${id}-hint`} className="visually-hidden">
        {hint}
      </span>
    </fieldset>
  );
}
