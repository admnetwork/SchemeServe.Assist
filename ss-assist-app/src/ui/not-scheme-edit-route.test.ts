import { describe, expect, it } from "vitest";
import { NOT_SCHEME_EDIT_TEXT, notSchemeEditRoute } from "./not-scheme-edit";

// Task T3b. What Assist does for each reason of a reply that is not a scheme edit. The text is fixed. No model text
// goes into it.
describe("notSchemeEditRoute", () => {
  it("opens the drop for a submission when a scheme is open", () => {
    expect(notSchemeEditRoute("submission", true)).toEqual({ kind: "open-drop", text: NOT_SCHEME_EDIT_TEXT.submission });
  });

  it("says to open a scheme first for a submission when no scheme is open", () => {
    expect(notSchemeEditRoute("submission", false)).toEqual({ kind: "say", text: NOT_SCHEME_EDIT_TEXT.noScheme });
    expect(NOT_SCHEME_EDIT_TEXT.noScheme).toMatch(/Open a scheme first/);
  });

  it.each(["quote", "case", "other"] as const)("gives the fixed text for %s, with a scheme open or not", (reason) => {
    expect(notSchemeEditRoute(reason, true)).toEqual({ kind: "say", text: NOT_SCHEME_EDIT_TEXT[reason] });
    expect(notSchemeEditRoute(reason, false)).toEqual({ kind: "say", text: NOT_SCHEME_EDIT_TEXT[reason] });
  });

  it("says what Assist understood and what to use instead", () => {
    expect(NOT_SCHEME_EDIT_TEXT.case).toMatch(/request about a case/);
    expect(NOT_SCHEME_EDIT_TEXT.case).toMatch(/Open or find/);
    expect(NOT_SCHEME_EDIT_TEXT.quote).toMatch(/Add a submission to start a quote/);
  });
});
