import { describe, expect, it } from "vitest";
import { page, q, setOf } from "../../../test/property-owners-set";
import { checkMapping } from "../../domain/ingest/check-mapping";
import { resolveDecisions } from "../../domain/ingest/resolve";
import { proposalOf, statusText } from "./decision-words";

// The words of a date that code offers when the submission gives a part of the date only (Nic, 2026-12-31). Synthetic data only.
describe("the words of an offered date", () => {
  it("say that Assist offers the date, and not that the model read a tick box", () => {
    const set = setOf([page("Risk", [q("Tested", "DatePicker", { text: "When was the wiring last tested?" })])]);
    const quote = "Wiring tested in November 2021";
    const checked = checkMapping(
      {
        facts: [{ id: "f1", topic: "risk", label: "Wiring", value: "November 2021", source: "submission", quote }],
        dispositions: [{ factId: "f1", state: "needs clarification", question: "When?", destination: { kind: "question", name: "Tested" } }],
      },
      quote,
      set,
      "FirstPremium",
      { now: new Date("2026-12-31T12:00:00Z") },
    );
    const [decision] = resolveDecisions(checked, set, "FirstPremium", { today: "2026-12-31" });
    expect(statusText({ status: "derived-chose", kind: "derive", derived: decision!.derived })).toBe("The submission gives no full date. Assist offers one. Not accepted yet.");
    expect(proposalOf(decision!)).toMatchObject({ option: "2021-11-01", mark: "Offer" });
  });
});
