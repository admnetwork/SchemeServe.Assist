// @vitest-environment jsdom
import { cleanup, configure, waitFor } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { test } from "../../../test/rule-result";
import { decline, listSpec, refer } from "../../../test/rules-review";
import { open, pressIn, row, status } from "../../../test/rules-review-view";

// A limit for two answers together on the page (slice 18). Synthetic values only.

configure({ asyncUtilTimeout: 4000, reactStrictMode: true });
afterEach(cleanup);

const QUOTE = "A fee and dogs of more than 40 together";
const parts = { anyOf: [[test("Fee", "more-than", "40")], [test("Dogs", "more-than", "40")]], untested: "The two must be added.", untestedKinds: ["missing-fact" as const] };

it.each([["Refers", refer], ["Declines", decline]] as const)("says that a part of the rule is lost, and offers one question for the total first: %s", async (word, make) => {
  await open(listSpec(QUOTE), { [`- ${QUOTE}`]: [make(QUOTE, "VetYN", parts)] });
  const name = new RegExp(`^${word} when`);
  expect(row(name).getByText("SchemeServe cannot add these answers in a rule. Each line above tests one of them alone, so no line finds a case where only the total passes the limit. Do you add one question for the total?")).toBeTruthy();
  const buttons = row(name).getAllByRole("button").map(({ textContent }) => textContent);
  expect(buttons.indexOf("Add a question")).toBe(0);
  expect(buttons[1]).toBe("Build it for each answer alone");
  pressIn(name, "Build it for each answer alone");
  expect(status()).toContain("No decision is open");
});

it("asks Assist for a question for the total, also when the model says nothing about the sum", async () => {
  const seen: unknown[] = [];
  await open(listSpec(QUOTE), { [`- ${QUOTE}`]: [refer(QUOTE, "VetYN", { anyOf: parts.anyOf })] }, { onFacts: (facts) => void seen.push(facts) });
  await waitFor(() => expect(seen).toMatchObject([[{ text: `- ${QUOTE}`, fact: "The total of the amounts together. A rule cannot add them." }]]));
});
