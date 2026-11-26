import type { Words } from "../../domain/rules/words";

// Rule words as React text. Question text is plain text in curly quotes. A form name is in mono.
// React writes each part as a text node, so no part renders as HTML.
export function WordsText({ words }: { words: Words }) {
  return (
    <>
      {words.map((part, index) =>
        part.kind === "name" ? <code key={index}>{part.text}</code> : part.kind === "question" ? `“${part.text}”` : part.text,
      )}
    </>
  );
}
