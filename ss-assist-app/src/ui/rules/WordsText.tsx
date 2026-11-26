import type { Words } from "../../domain/rules/words";

// Rule words as React text. Question text is plain text in curly quotes. A form name and a case value are in mono.
// React writes each part as a text node, so no part renders as HTML.
export function WordsText({ words }: { words: Words }) {
  return (
    <>
      {words.map((part, index) =>
        part.kind === "name" || part.kind === "case" ? <code key={index}>{part.text}</code> : part.kind === "question" ? `“${part.text}”` : part.text,
      )}
    </>
  );
}
