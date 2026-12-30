// Change the strings of a JSON text and keep each other character of it (slice 13 Task 12). So a value with a quote or a line
// end stays correct JSON, and a number keeps its form.

export function isJson(text: string): boolean {
  if (!/^\s*[{[]/.test(text)) return false;
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

// text must be correct JSON. onString gets each string and each key with no escape. For a value
// that is a string, field is its key. onNumber gets the text of each number, and
// a changed number becomes a string.
export function mapJson(text: string, onString: (value: string, field?: string) => string, onNumber: (value: string) => string = (value) => value): string {
  // "<\/" is "</" in JSON. source-text.ts writes it, so that the data cannot hold its end mark.
  const quoted = (value: string) => JSON.stringify(value).replaceAll("</", "<\\/");
  const parts: string[] = [];
  let kept = 0;
  const replace = (start: number, end: number, value: string) => {
    parts.push(text.slice(kept, start), quoted(value));
    kept = end;
  };
  // The last string, and where it ends.
  let last: { value: string; end: number } | undefined;
  let at = 0;
  while (at < text.length) {
    const code = text.charCodeAt(at);
    if (code === 34) {
      const start = at;
      let escaped = false;
      for (at += 1; text.charCodeAt(at) !== 34; at += 1) {
        if (text.charCodeAt(at) !== 92) continue;
        escaped = true;
        at += 1;
      }
      at += 1;
      const value = escaped ? (JSON.parse(text.slice(start, at)) as string) : text.slice(start + 1, at - 1);
      const next = onString(value, last && text.slice(last.end, start).trim() === ":" ? last.value : undefined);
      last = { value, end: at };
      if (next !== value) replace(start, at, next);
    } else if (code === 45 || (code >= 48 && code <= 57)) {
      const start = at;
      while (at < text.length && /[-+.\deE]/.test(text[at])) at += 1;
      const value = text.slice(start, at);
      const next = onNumber(value);
      if (next !== value) replace(start, at, next);
    } else at += 1;
  }
  parts.push(text.slice(kept));
  return parts.join("");
}
