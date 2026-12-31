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

const LOST = { refer: "SchemeServe does not refer a case where only the total passes the limit.", decline: "SchemeServe does not decline a case where only the total passes the limit." };
const buttonsOf = (name: RegExp) => row(name).getAllByRole("button").map(({ textContent }) => textContent);

it.each([["Refers", refer, LOST.refer], ["Declines", decline, LOST.decline]] as const)("says which cases are lost, and offers one question for the total first: %s", async (word, make, lost) => {
  await open(listSpec(QUOTE), { [`- ${QUOTE}`]: [make(QUOTE, "VetYN", parts)] });
  const name = new RegExp(`^${word} when`);
  expect(row(name).getByText(`SchemeServe cannot add these answers in a rule, so this rule tests each one alone. ${lost} Do you add one question for the total?`)).toBeTruthy();
  expect(buttonsOf(name).slice(0, 2)).toEqual(["Add a question", "Build it for each answer alone"]);
  pressIn(name, "Build it for each answer alone");
  expect(status()).toContain("No decision is open");
});

const ONE_LIMIT = "A fee and dogs of more than 40";
const WHICH = `The text gives one limit for these answers. Does it mean each one alone, or their total? This rule tests each one alone. If the text means the total, ${LOST.decline}`;

it("asks if one limit is for each answer or for their total", async () => {
  await open(listSpec(ONE_LIMIT), { [`- ${ONE_LIMIT}`]: [decline(ONE_LIMIT, "VetYN", { anyOf: parts.anyOf })] });
  expect(row(/^Declines when/).getByText(WHICH)).toBeTruthy();
  expect(buttonsOf(/^Declines when/).slice(0, 2)).toEqual(["Each one alone", "Their total: add a question"]);
  pressIn(/^Declines when/, "Their total: add a question");
  expect(row(/^Declines when/).getByRole("button", { name: /^Their total: add a question/ }).getAttribute("aria-expanded")).toBe("true");
  pressIn(/^Declines when/, "Each one alone");
  expect(status()).toContain("No decision is open");
});

it("shows it beside another question about the same rule", async () => {
  await open(listSpec(ONE_LIMIT), { [`- ${ONE_LIMIT}`]: [decline(ONE_LIMIT, "VetYN", { anyOf: parts.anyOf, untested: "Unless agreed.", untestedKinds: ["exception"] })] });
  expect(row(/^Declines when/).getByText(WHICH)).toBeTruthy();
  expect(row(/^Declines when/).getByText("Do you build the rule without the part that no question tests?")).toBeTruthy();
  expect(buttonsOf(/^Declines when/)).toContain("Add a question");
});

it("asks Assist for a question for the total, also when the model says nothing about the sum", async () => {
  const seen: unknown[] = [];
  await open(listSpec(QUOTE), { [`- ${QUOTE}`]: [refer(QUOTE, "VetYN", { anyOf: parts.anyOf })] }, { onFacts: (facts) => void seen.push(facts) });
  await waitFor(() => expect(seen).toMatchObject([[{ text: `- ${QUOTE}`, fact: "The total of the amounts together. A rule cannot add them." }]]));
});
