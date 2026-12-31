// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { itemOf, specItems, specSet } from "../../../test/rating-items";
import type { RatingSpec } from "../../domain/build/ratings/items";
import { useRatingEdits } from "./useRatingEdits";

afterEach(cleanup);

const set = specSet();
const READ = specItems();
const open = (read: RatingSpec = specItems()) => renderHook((props: { read: RatingSpec }) => useRatingEdits({ read: props.read, set }), { initialProps: { read } });
const first = (hook: ReturnType<typeof open>) => hook.result.current.review.examples[0]!;

describe("useRatingEdits", () => {
  it("starts with no change for another build, and keeps its content while the person only moves", () => {
    const hook = renderHook(({ owner }) => useRatingEdits({ read: READ, set, owner }), { initialProps: { owner: "one" } });
    act(() => void hook.result.current.typeResult("buildings-rate", 0, "0.95"));
    const { content } = hook.result.current;
    act(() => hook.result.current.showRow({ item: "buildings-rate", cell: 1 }));
    expect(hook.result.current.content).toBe(content);
    hook.rerender({ owner: "two" });
    expect(hook.result.current.changes).toBe(0);
  });

  it("takes the text of a cell, and gives the message of a wrong text", () => {
    const hook = open();
    let message: string | undefined;
    act(() => void (message = hook.result.current.typeResult("buildings-rate", 0, "0.95")));
    expect(message).toBeUndefined();
    expect(hook.result.current.changes).toBe(1);
    expect(first(hook).change).not.toBe("0.00");
    act(() => void (message = hook.result.current.typeResult("buildings-rate", 0, "x")));
    expect(message).toMatch(/number/);
    expect(hook.result.current.changes).toBe(1);
  });

  it("goes back, and counts a switch as a change", () => {
    const hook = open();
    act(() => void hook.result.current.typeResult("buildings-rate", 0, "0.95"));
    act(() => hook.result.current.setSettings({ iptOnFee: true }));
    expect(hook.result.current.changes).toBe(2);
    act(() => hook.result.current.undo(hook.result.current.review.places[0]!.key));
    act(() => hook.result.current.setSettings({ iptOnFee: false }));
    expect(hook.result.current.changes).toBe(0);
    act(() => void hook.result.current.typeResult("buildings-rate", 0, "0.95"));
    act(() => hook.result.current.undoAll());
    expect(hook.result.current.changes).toBe(0);
    expect(first(hook).change).toBe("0.00");
  });

  it("holds the switch and the level of the covers with no price", () => {
    const hook = open({ ...specItems(), noPrice: [{ name: "Liability", chosenBy: [{ question: "Gone", answer: "Yes" }] }] });
    expect(hook.result.current.review.noPrice).toMatchObject([{ cover: "Liability", state: "no-rule" }]);
    act(() => hook.result.current.setSettings({ pricedWithout: ["Liability"], noPriceLevel: 5 }));
    expect(hook.result.current.review.noPrice).toMatchObject([{ state: "without" }]);
    expect(hook.result.current.changes).toBe(2);
    act(() => hook.result.current.undoAll());
    expect(hook.result.current.changes).toBe(0);
  });

  it("keeps two changes that come before the next render", () => {
    const hook = open();
    act(() => {
      hook.result.current.typeResult("buildings-rate", 0, "0.95");
      hook.result.current.typeResult("buildings-rate", 1, "0.65");
    });
    expect(hook.result.current.changes).toBe(2);
  });

  it("keeps a change through a new read, and asks when the specification changed", () => {
    const hook = open();
    act(() => void hook.result.current.typeResult("buildings-rate", 0, "0.95"));
    const next = specItems();
    Object.assign(itemOf(next, "buildings-rate").cells[0]!, { value: "0.90" });
    hook.rerender({ read: next });
    const [place] = hook.result.current.review.places;
    expect(place!.state).toBe("spec-changed");
    act(() => hook.result.current.keep(place!.key));
    expect(hook.result.current.review.places[0]!.state).toBe("applied");
  });

  it("gives an example that uses the row of the person", () => {
    const hook = open();
    act(() => hook.result.current.showRow({ item: "buildings-rate", cell: 6 }));
    const row = hook.result.current.review.examples.at(-1)!;
    expect(row.id).toBe("row");
    expect(row.priced.properties[0]!.MP_PropertyType).toBe("Warehouse");
  });
});
