import { describe, expect, it } from "vitest";
import { workshop, workshopSet } from "../../../../test/rating-fixed";
import { changeResult, leaveOut, type RatingEdit } from "./edits";
import type { RatingSpec } from "./items";
import { reviewRating, settingEffects, withTax } from "./review";
import { RATING_SETTINGS, type RatingSettings } from "./settings";

// A cover whose premium is a percentage of the premium of other covers, for each property (slice 12 Part B Task 24). A made-up workshop scheme.

const set = workshopSet();
const { spec: read, aside } = workshop();
const property = (glass: string) => ({ MP_BuildingSI: "100000", MP_ToolsSI: "50000", MP_GlassYN: glass, MP_TransitYN: "No", MP_Alarm: "Fitted" });
type Own = { settings?: Partial<RatingSettings>; spec?: RatingSpec; edits?: (spec: RatingSpec) => RatingEdit[]; properties?: ReturnType<typeof property>[]; claims?: string };
function inputOf({ settings, spec = read, edits, properties = [property("Yes")], claims = "Yes" }: Own = {}) {
  const all = withTax(spec);
  return { read: all, set, edits: [...changeResult(all, [], "ipt", 0, { state: "built", value: "12" }), ...(edits?.(all) ?? [])], settings: { ...RATING_SETTINGS, ...settings }, rules: { levels: [7] }, cases: [{ id: "a", label: "", priced: { answers: { ClaimsYN: claims }, properties } }] };
}
const review = (own?: Own) => reviewRating(inputOf(own));
const net = (own?: Own) => {
  const [example] = review(own).examples;
  return "amounts" in example!.now ? example!.now.amounts.net : example!.now.reasons;
};
const glass = (spec: RatingSpec) => spec.items.find(({ label }) => label === "Glass")!.id;

describe("A percentage of the premium of other covers", () => {
  it("is a part of the covers that the text names, when the client wants the cover", () => {
    expect(read.items.find(({ label }) => label === "Glass")).toMatchObject({ basis: "loading", share: { cover: "Glass" }, covers: ["Building", "Tools"], factors: [{ question: "MP_GlassYN", kind: "answers" }], cells: [{ state: "built", value: "20", when: [{ answers: ["Yes"] }] }, { state: "not-built", when: [{ answers: ["No"] }] }] });
    expect(review().faults).toEqual([]);
    expect(review().noPrice.map(({ cover, state }) => [cover, state])).toEqual([["Goods in transit", "refers"]]);
  });

  it("goes aside with a minimum of its own", () => {
    expect(aside).toMatchObject([{ given: { label: "Goods in transit" }, reasons: ["The percentage has its own minimum or maximum, and Assist cannot build that yet."] }]);
  });

  // The two covers have 200.00 each. The claims give 10%, and the alarm takes 5% off.
  it.each<[string, Partial<RatingSettings>, string]>([
    ["200.00 x 1.10 x 0.95 = 209.00, and 209.00 x 1.20 = 250.80", {}, "501.60"],
    ["209.00 and 20% of 200.00 give 249.00", { shareOn: "base" }, "498.00"],
    ["200.00 x 1.05 = 210.00, and 210.00 x 1.20 = 252.00", { loadings: "add" }, "504.00"],
    ["200.00 x 1.25 = 250.00", { loadings: "add", shareOn: "base" }, "500.00"],
  ])("has the hand price: %s", (_, settings, price) => {
    expect(net({ settings })).toBe(price);
  });

  it("counts for the properties with the cover only", () => {
    // Without claims: 190.00 x 1.20 = 228.00 for each cover of the first property, and 190.00 for each one of the second.
    expect(net({ claims: "No", properties: [property("Yes"), property("No")] })).toBe("836.00");
  });

  it("asks about the order, and shows what the other choice does", () => {
    expect(review().open).toContainEqual(expect.objectContaining({ label: "Glass", does: "Use the premium with its loadings", reason: "The specification does not say if the percentage of Glass is on the premium with its loadings or without them. The rating puts the amount in the premiums of Building and Tools." }));
    expect(settingEffects(inputOf()).shareOn).toMatchObject({ change: "-4.03" });
    expect(review({ settings: { shareOn: "base" } }).open.find(({ label }) => label === "Glass")).toMatchObject({ does: "Use the premium without its loadings" });
  });

  it.each([[" before any loading", "base", "498.00"], [" after the loadings", "loaded", "501.60"]])("uses the words%s of the specification, and does not ask", (words, on, price) => {
    const { spec } = workshop(words);
    expect(spec.items.find(({ label }) => label === "Glass")!.share).toEqual({ cover: "Glass", on });
    expect(net({ spec, settings: { shareOn: on === "base" ? "loaded" : "base" } })).toBe(price);
    expect(review({ spec }).open.filter(({ label }) => label === "Glass")).toEqual([]);
  });

  it("refers the cover again when the person leaves the percentage out", () => {
    const own = review({ edits: (spec) => leaveOut(spec, [], glass(spec)) });
    expect(own.noPrice.map(({ cover, state }) => [cover, state])).toEqual([["Goods in transit", "refers"], ["Glass", "refers"]]);
  });
});
