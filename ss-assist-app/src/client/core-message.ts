// The message of an error body from SchemeServe, for a refused or failed write.
// Core registers its error writers in every environment (BaseApi/Startup.cs:818-820). They write two kinds of body:
// - a ProblemDetails for a BadRequestException, with the message in title (BaseApi/Middleware/BadRequestExceptionWriter.cs:58-60),
// - an Error for other exceptions, with the message in Message (BaseApi/Middleware/ExceptionWriter.cs:34-56,
//   SchemeServe.Libs/SchemeServe.Core.Common/Models/Error.cs:15).
// Assist takes only the title or the message. It never takes the stack trace, the data, the errors, or the exception
// type. ExceptionWriterWithStacktrace, the second writer, can add a stack trace. Assist drops it too.
// The text stays in memory. It never goes to the Worker, to browser storage, to a Source, or to a log line.

export const CORE_MESSAGE_MAX = 500;

const FIELDS = ["title", "Title", "message", "Message"] as const;

// Each control character, line break, and run of spaces becomes one space.
function oneLine(text: string): string {
  return text.replace(/[\u0000-\u001f\u007f\s]+/g, " ").trim();
}

// The message, or null when the body has none that Assist can read. It never throws.
// A message above CORE_MESSAGE_MAX characters is shortened, and the text says so.
export function coreMessage(body: string | undefined): string | null {
  if (body === undefined || body === "") return null;
  let json: unknown;
  try {
    json = JSON.parse(body);
  } catch {
    return null;
  }
  if (typeof json !== "object" || json === null || Array.isArray(json)) return null;
  const record = json as Record<string, unknown>;
  for (const field of FIELDS) {
    const value = Object.hasOwn(record, field) ? record[field] : undefined;
    if (typeof value !== "string") continue;
    const text = oneLine(value);
    if (text === "") continue;
    return text.length > CORE_MESSAGE_MAX ? `${text.slice(0, CORE_MESSAGE_MAX)} (shortened)` : text;
  }
  return null;
}
