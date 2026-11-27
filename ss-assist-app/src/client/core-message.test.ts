import { describe, expect, it } from "vitest";
import { CORE_MESSAGE_MAX, coreMessage } from "./core-message";

// The message of a refused or failed SchemeServe call. Core writes a ProblemDetails body for a BadRequestException
// (BaseApi/Middleware/BadRequestExceptionWriter.cs:58-60) and an Error body for other exceptions
// (BaseApi/Middleware/ExceptionWriter.cs:34-56, Core.Common/Models/Error.cs). Synthetic bodies only.

describe("coreMessage", () => {
  it("takes the title of a ProblemDetails body", () => {
    const body = JSON.stringify({ type: "https://http.cat/400", title: "Synthetic refusal", status: 400, errors: { Status: ["Synthetic error"] }, correlationId: "c-1" });
    expect(coreMessage(body)).toBe("Synthetic refusal");
  });

  it("takes the Message of an Error body, and never the stacktrace, the data, or the exception type", () => {
    const body = JSON.stringify({
      CorrelationId: "c-2",
      StatusCode: 500,
      ExceptionType: "SyntheticException",
      Message: "Synthetic failure",
      Stacktrace: ["at Synthetic.Secret.Method()"],
      Data: { key: "Synthetic data" },
    });
    expect(coreMessage(body)).toBe("Synthetic failure");
  });

  it("takes message in camel case too", () => {
    expect(coreMessage(JSON.stringify({ message: "Synthetic camel" }))).toBe("Synthetic camel");
  });

  it("gives null for a body with no title or message", () => {
    expect(coreMessage(JSON.stringify({ exceptionType: "X", stacktrace: ["at Y"], errors: { a: ["b"] }, data: { c: 1 } }))).toBeNull();
  });

  it.each<[string, string | undefined]>([
    ["no body", undefined],
    ["an empty body", ""],
    ["text that is not JSON", "<html>Synthetic</html>"],
    ["a JSON list", "[1, 2]"],
    ["a JSON string", '"Synthetic"'],
    ["a title that is not text", JSON.stringify({ title: 42 })],
    ["a title of spaces", JSON.stringify({ title: "   " })],
  ])("gives null for %s", (_name, body) => {
    expect(coreMessage(body)).toBeNull();
  });

  it("shortens a long message to the limit and says that it is shortened", () => {
    const text = coreMessage(JSON.stringify({ title: "a".repeat(CORE_MESSAGE_MAX + 50) }));
    expect(CORE_MESSAGE_MAX).toBe(500);
    expect(text).toBe(`${"a".repeat(CORE_MESSAGE_MAX)} (shortened)`);
  });

  it("puts each line break and control character as one space", () => {
    expect(coreMessage(JSON.stringify({ title: "Synthetic\r\n  line\ttwo\u0000" }))).toBe("Synthetic line two");
  });
});
