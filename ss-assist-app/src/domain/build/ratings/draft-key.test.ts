import { describe, expect, it } from "vitest";
import { DEV_CHECK, DRAFT_KEY, DRAFT_KEY_IPT, type KeyCase } from "../../../../test/rating-key";
import { specItems, specSet } from "../../../../test/rating-items";
import { buildRating } from "./build-rating";
import { expectedPrice } from "./expected-price";
import { prepareSet } from "./prepare-set";
import { priceRating } from "./price";
import { RATING_SETTINGS } from "./settings";

// Slice 12 Task 18: the made-up cases T1, T2, T4, and T8 of the invented specification. test/rating-key.ts has each step of
// the hand calculation. The key is a DRAFT: an agent worked it out, and nobody approved it.

const pick = ({ net, ipt, fee, total }: { net: string; ipt: string; fee: string; total: string }) => ({ net, ipt, fee, total });

describe("the draft price key", () => {
  it("is a draft that nobody approved", () => {
    expect(RATING_SETTINGS.keyApprovedBy).toBeUndefined();
  });

  it.each(DRAFT_KEY.map((one): [string, KeyCase] => [one.ref, one]))("%s: the hand price, the direct price, and the built rating agree", (_, { priced, price, refers }) => {
    const direct = expectedPrice(specItems(), priced, { iptRate: DRAFT_KEY_IPT });
    expect(direct.ok && pick(direct.price)).toEqual(price);
    expect(direct.ok && direct.price.refers.length > 0).toBe(refers);
    const prepared = prepareSet(specSet(), specItems());
    if (!prepared.ok) throw new Error(prepared.reason);
    const built = buildRating(specItems(), prepared.prepared, { iptRate: DRAFT_KEY_IPT });
    if (!built.ok) throw new Error(built.reasons.join(" "));
    const calculated = priceRating(built.built.body, prepared.prepared.set, priced);
    expect(calculated.ok && pick(calculated.price)).toEqual(price);
  });

  it.each(DEV_CHECK.map((one) => [one.ref, one] as const))("%s of the price check on dev: the hand price, the direct price, and the built rating agree", (_, { priced, net, total }) => {
    expect(expectedPrice(specItems(), priced, { iptRate: DRAFT_KEY_IPT })).toMatchObject({ ok: true, price: { net, total } });
    const prepared = prepareSet(specSet(), specItems());
    if (!prepared.ok) throw new Error(prepared.reason);
    const built = buildRating(specItems(), prepared.prepared, { iptRate: DRAFT_KEY_IPT });
    if (!built.ok) throw new Error(built.reasons.join(" "));
    expect(priceRating(built.built.body, prepared.prepared.set, priced)).toMatchObject({ ok: true, price: { net, total } });
  });

  it.each(DRAFT_KEY.flatMap(({ ref, priced, otherAnswers }) => otherAnswers.map((other) => [ref, other.question, priced, other] as const)))("%s: another answer to question %s gives the other hand price, also from the built rating", (_, __, priced, { settings, total }) => {
    const all = { ...RATING_SETTINGS, ...settings };
    const direct = expectedPrice(specItems(), priced, { iptRate: DRAFT_KEY_IPT, settings: all });
    expect(direct.ok && direct.price.total).toBe(total);
    const prepared = prepareSet(specSet(), specItems(), all);
    if (!prepared.ok) throw new Error(prepared.reason);
    const built = buildRating(specItems(), prepared.prepared, { iptRate: DRAFT_KEY_IPT, settings: all });
    if (!built.ok) throw new Error(built.reasons.join(" "));
    const calculated = priceRating(built.built.body, prepared.prepared.set, priced);
    expect(calculated.ok && calculated.price.total).toBe(total);
  });
});
