// @vitest-environment jsdom
import { cleanup, configure } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { adds, listSpec } from "../../../test/rules-review";
import { open, pressIn, row, status } from "../../../test/rules-review-view";
import { RULES_TEXT } from "./rules-review-text";

// An endorsement for every policy on the page (slice 18). Synthetic values only.

configure({ asyncUtilTimeout: 4000, reactStrictMode: true });
afterEach(cleanup);

const EVERY = "Each kennel gets E1";
const ROWS = "\n## 2. Endorsements\n\n| Ref | Title | Full wording |\n| --- | --- | --- |\n| E1 | Alarm | An alarm is set each night. |\n";

it("asks if an endorsement goes on every case, and builds it with one press", async () => {
  await open(listSpec(EVERY) + ROWS, { [`- ${EVERY}`]: [adds(EVERY, "E1", { anyOf: [], untested: "It goes on each policy.", untestedKinds: ["remark"] })] });
  const item = () => row(/^Adds endorsement E1 to every case$/);
  expect(item().getByText("This endorsement has no condition, so it goes on every case. Does the text say that? If the text has a condition, leave this rule out, and add it in SchemeServe with that condition.")).toBeTruthy();
  expect(item().queryByText(RULES_TEXT.untestedOnly)).toBeNull();
  expect(item().getAllByRole("button").map(({ textContent }) => textContent)).toEqual(["Build it for every case", "Leave out", "Open details"]);
  pressIn(/^Adds endorsement E1 to every case$/, "Build it for every case");
  expect(status()).toContain("No decision is open");
});
