// The short error text of a failed model call (first live run, 2026-12-02: an extract-facts call failed and left no
// reason). The record binding sends it with POST /failed, and the recorder cleans it again. It holds the error name, the
// HTTP status when the error has one, and the message. It never holds a header or an env value: the binding reads only
// name, status, and message. The message comes from env.AI.run, so the cleaning also removes each run that looks like a
// credential. This module uses only plain JavaScript, so workerd and Node both run it.

export const ERROR_TEXT_MAX = 300;

const REMOVED = "[removed]";

export function errorText(error: unknown): string {
  if (!(error instanceof Error)) return typeof error === "string" ? cleanErrorText(`string: ${error}`) : typeof error;
  const status = (error as { status?: unknown }).status;
  const head = typeof status === "number" && Number.isInteger(status) ? `${error.name} (status ${status})` : error.name;
  return cleanErrorText(`${head}: ${error.message}`);
}

export function cleanErrorText(text: string): string {
  return (
    text
      // A scheme and its credential, such as "Bearer <token>" or "Basic <value>".
      .replace(/\b(bearer|basic)\s+[^\s"',;]+/gi, `$1 ${REMOVED}`)
      // A value after a key word, such as "api_token=<value>", '"token": "<value>"', or "cookie: <value>".
      .replace(/\b(authorization|api[_-]?key|api[_-]?token|access[_-]?token|token|secret|password|cookie|set-cookie)\b(["']?\s*[:=]\s*["']?)(?!\[removed\])[^\s"',;]+/gi, `$1$2${REMOVED}`)
      // Each long run of token characters, such as a key, a hash, or an account id.
      .replace(/[A-Za-z0-9_\-+/=.]{32,}/g, REMOVED)
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, ERROR_TEXT_MAX)
  );
}
