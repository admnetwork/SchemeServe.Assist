import { describe, expect, it } from "vitest";
import { page, q, setOf } from "../../../test/property-owners-set";
import type { QuoteDraft } from "../quote/quote-answers";
import { checkMapping } from "./check-mapping";
import type { Mapping } from "./facts";
import { acceptDerived, answerDecision, listKey, resolveDecisions, wantsList, type Decision, type ListSuggestion } from "./resolve";

// The suggestion of the model from a full list (slice 13 Task 49). It is no answer before the person accepts it. All made up.

const OPTIONS = Array.from({ length: 256 }, (_, n) => `Trade ${n}`);
const SUBMISSION = "Trade: tea shop";

function decide(value = "tea shop", options: readonly string[] = OPTIONS, more: { listed?: ReadonlyMap<string, ListSuggestion>; draft?: QuoteDraft; derivedNeedsAccept?: boolean } = {}): Decision {
  const set = setOf([page("Page1", [q("Trade", "DropDown", { options: options.map((item) => ({ key: item, value: item })) })])]);
  const mapping: Mapping = {
    facts: [{ id: "fact-1", topic: "risk", label: "Trade", value, source: "submission", quote: SUBMISSION }],
    dispositions: [{ factId: "fact-1", state: "mapped", destination: { kind: "question", name: "Trade" }, value }],
  };
  const checked = checkMapping(mapping, SUBMISSION, set, "FirstPremium");
  return resolveDecisions(checked, set, "FirstPremium", more).find((item) => item.kind === "misfit")!;
}
const listed = (option: string, value = "tea shop") => new Map([[listKey({ key: decide(value).key, value }), { option, reason: "Near." }]]);

describe("a suggestion from a full list", () => {
  it("is wanted for a misfit of a long list only", () => {
    expect(wantsList(decide())).toBe(true);
    expect(wantsList(decide("tea shop", OPTIONS.slice(1)))).toBe(false);
    expect(wantsList(decide("[x]"))).toBe(false);
  });

  it("shows the option of the list with the reason, and closes nothing", () => {
    for (const derivedNeedsAccept of [true, false]) {
      expect(decide("tea shop", OPTIONS, { listed: listed("trade  7"), derivedNeedsAccept })).toMatchObject({ derived: { value: "Trade 7", computed: null, note: "Near.", preselected: true, by: "list" }, closed: null });
    }
  });

  it("drops an option that is not in the list, and a suggestion for another value", () => {
    expect(decide("tea shop", OPTIONS, { listed: listed("Tea Palace") }).derived).toBeNull();
    expect(decide("tea shop", OPTIONS, { listed: listed("Trade 7", "smithy") }).derived).toBeNull();
  });

  it("is the answer of the person after the accept, and never replaces one", () => {
    const decision = decide("tea shop", OPTIONS, { listed: listed("Trade 7") });
    const accepted = acceptDerived(new Map(), decision);
    expect(accepted.ok && [...accepted.draft]).toEqual([["Trade", { value: "Trade 7", source: "person" }]]);
    const own = answerDecision(new Map(), decision, "Trade 9");
    expect(own.ok && acceptDerived(own.draft, decision)).toEqual({ ok: false, reason: "closed-by-person" });
  });
});
