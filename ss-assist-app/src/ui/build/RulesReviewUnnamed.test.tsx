// @vitest-environment jsdom
import { cleanup, configure } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { test } from "../../../test/rule-result";
import { adds, listSpec } from "../../../test/rules-review";
import { open, pressIn, row } from "../../../test/rules-review-view";
import { RULES_TEXT } from "./rules-review-text";

// The first answer for a rule whose text names no endorsement (slice 18). Synthetic values only.

configure({ asyncUtilTimeout: 4000, reactStrictMode: true });
afterEach(cleanup);

const ROWS = "\n## 2. Endorsements\n\n| Ref | Title | Full wording |\n| --- | --- | --- |\n| E1 | Alarm | An alarm is set each night. |\n";
const RULE = /^Adds an endorsement when/;
const NONE = "No endorsement in the list matches the words of this text. Type the wording of a new one, or choose one from the list.";
const start = (quote: string) => open(listSpec(quote) + ROWS, { [`- ${quote}`]: [adds(quote, "", { endorsement: null, anyOf: [[test("FenceYN", "is", "No")]] })] });
// True when the button for a new wording is before the list.
const isFormFirst = () => {
  const [form, list] = [row(RULE).getByRole("button", { name: /^Type or paste the wording of a new endorsement/ }), row(RULE).getByRole("combobox", { name: /^Endorsement/ })];
  return Boolean(form.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING);
};

it("offers a new wording before the list when no endorsement matches the text, and says so", async () => {
  await start("A site with no fence has a clause of its own");
  expect(row(RULE).getByText(NONE)).toBeTruthy();
  expect(isFormFirst()).toBe(true);
  pressIn(RULE, RULES_TEXT.typeNewWording);
  expect(row(RULE).getByLabelText(/^Wording/)).toBeTruthy();
});

it("offers the list first when an endorsement matches the text", async () => {
  await start("A site with no fence needs the alarm clause");
  expect(row(RULE).queryByText(NONE)).toBeNull();
  expect(isFormFirst()).toBe(false);
});
