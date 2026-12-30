import { describe, expect, it } from "vitest";
import { NOT_SENT_FAILURES } from "../client/api";
import { failureText, notSent } from "./step-failure";

// One failure text and one not-sent rule for the step runners of the import, the endorsement update, and the
// endorsement load. Each text is the text that the three runners gave before.

describe("failureText", () => {
  it("names the status of an http failure", () => {
    expect(failureText("http", 500)).toBe("SchemeServe returned status 500.");
  });

  it("gives the plain text of each kind", () => {
    expect(failureText("network", undefined)).toBe("Assist could not connect to SchemeServe.");
    expect(failureText("timeout", undefined)).toBe("SchemeServe did not answer in time.");
    expect(failureText("bad-json", 200)).toBe("The answer is not JSON that Assist can read.");
    expect(failureText("session-ended", 401)).toBe("The session ended.");
    expect(failureText("signed-out", undefined)).toBe("The session ended.");
    expect(failureText("read-only", undefined)).toBe("This session cannot write on this environment.");
    expect(failureText("incomplete", undefined)).toBe("SchemeServe sent the list in parts that do not agree.");
    expect(failureText("dropped", undefined)).toBe("");
  });

  it("gives each message of a refused body, with its field name", () => {
    expect(failureText("invalid", 400, [{ name: "Title", message: "Required." }, { message: "Bad body." }])).toBe("SchemeServe refused it: Title: Required. Bad body.");
  });

  it("names the kind of any other failure", () => {
    expect(failureText("http", undefined)).toBe("The call failed (http).");
    expect(failureText("bad-id", undefined)).toBe("The call failed (bad-id).");
    expect(failureText("stopped", undefined)).toBe("The call failed (stopped).");
    expect(failureText("auth-route", undefined)).toBe("The call failed (auth-route).");
  });

  it("says in plain words that the sign-in expired during a write, and that a new Confirm continues", () => {
    expect(failureText("unauthorized-after-send", 401)).toBe("The sign-in expired during the call. It is valid again now, so a new Confirm continues the run.");
  });
});

describe("notSent", () => {
  it("is true for each failure that the client refuses before the send", () => {
    expect([...NOT_SENT_FAILURES].sort()).toEqual(["auth-route", "bad-path", "no-token", "read-only", "signed-out", "unknown-base"]);
    for (const kind of NOT_SENT_FAILURES) expect(notSent(kind), kind).toBe(true);
  });

  it("is false for a failure after the send", () => {
    expect(notSent("unauthorized-after-send")).toBe(false);
    expect(notSent("timeout")).toBe(false);
    expect(notSent("http")).toBe(false);
    expect(notSent("invalid")).toBe(false);
  });
});
