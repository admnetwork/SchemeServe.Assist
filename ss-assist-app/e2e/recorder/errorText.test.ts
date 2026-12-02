import { describe, expect, it } from "vitest";
import { cleanErrorText, errorText, ERROR_TEXT_MAX } from "./errorText";

// The short error text of a failed model call (first live run, 2026-12-02). The record binding sends it with /failed,
// and the recorder cleans it again. It holds the error name, the status, and the message, never a header, an env value,
// or a token. Synthetic texts only.

describe("errorText", () => {
  it("gives the name, the status, and the message of an error", () => {
    expect(errorText(Object.assign(new Error("Request timeout"), { status: 504 }))).toBe("Error (status 504): Request timeout");
    expect(errorText(new TypeError("fetch failed"))).toBe("TypeError: fetch failed");
  });

  it("gives a fixed text for a value that is not an Error", () => {
    expect(errorText("plain text")).toBe("string: plain text");
    expect(errorText({ headers: { authorization: "Bearer x" } })).toBe("object");
    expect(errorText(undefined)).toBe("undefined");
  });
});

describe("cleanErrorText", () => {
  it("removes a bearer token, a credential after a key word, and each long token-like run", () => {
    const text = cleanErrorText(
      'Bearer abc.DEF-123 Authorization: Basic Zm9vOmJhcg== api_token=s3cr3t "token": "t0k3n" password=hunter2 cookie: a=b id ef056ebef7193953b503867b84027896 ok',
    );
    for (const secret of ["abc.DEF-123", "Zm9vOmJhcg==", "s3cr3t", "t0k3n", "hunter2", "a=b", "ef056ebef7193953b503867b84027896"]) expect(text).not.toContain(secret);
    expect(text).toContain("ok");
  });

  it("folds white space and cuts the text", () => {
    expect(cleanErrorText("a\n\n  b\tc")).toBe("a b c");
    expect(cleanErrorText("word ".repeat(200)).length).toBeLessThanOrEqual(ERROR_TEXT_MAX);
    expect(ERROR_TEXT_MAX).toBe(300);
  });
});
