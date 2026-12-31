// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { FoldList, SearchList } from "./SearchList";

afterEach(cleanup);

const items = (count: number) => Array.from({ length: count }, (_, index) => ({ key: String(index), text: `Item ${index}`, node: (isHidden: boolean) => <li key={index} hidden={isHidden}>{`Item ${index}`}</li> }));
const list = (count: number, reveal?: { key: string }) => <SearchList label="Made-up items" name="made-up" className="map-list" items={items(count)} reveal={reveal} />;
const search = () => screen.queryByRole<HTMLInputElement>("searchbox", { name: "Search: Made-up items" });

describe("A list with a search", () => {
  it("has a search only when it is long", () => {
    render(list(10));
    expect(search()).toBeNull();
    cleanup();
    render(list(11));
    expect(search()).toBeTruthy();
  });

  it("hides the other items, and says when no item matches", () => {
    render(list(30));
    fireEvent.change(search()!, { target: { value: "ITEM 29" } });
    expect(screen.getAllByRole("listitem")).toHaveLength(1);
    fireEvent.change(search()!, { target: { value: "absent" } });
    expect(screen.queryAllByRole("listitem")).toHaveLength(0);
    expect(screen.getByRole("status").textContent).toBe("No item matches.");
  });

  it("keeps the search while it has text, so that a list that became short never hides items with no way back", () => {
    const view = render(list(11));
    fireEvent.change(search()!, { target: { value: "item 10" } });
    view.rerender(list(10));
    expect(screen.queryAllByRole("listitem")).toHaveLength(0);
    fireEvent.change(search()!, { target: { value: "" } });
    expect(screen.getAllByRole("listitem")).toHaveLength(10);
    expect(search()).toBeNull();
  });

  it("never hides an item with a problem", () => {
    const rows = (bad: number) => <SearchList label="Made-up items" name="made-up" className="map-list" items={items(30).map((item, index) => ({ ...item, isProblem: index === bad }))} />;
    const view = render(rows(4));
    fireEvent.change(search()!, { target: { value: "item 29" } });
    expect(screen.getAllByRole("listitem").map(({ textContent }) => textContent)).toEqual(["Item 4", "Item 29"]);
    expect(screen.getByRole("status").textContent).toBe("1 of 30 match.");
    // The row does not go while the person repairs it.
    view.rerender(rows(-1));
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
    fireEvent.change(search()!, { target: { value: "item 2" } });
    expect(screen.getByText("Item 4").closest("[hidden]")).toBeTruthy();
  });

  it("clears the search when the page goes to an item, so that the item shows", () => {
    const view = render(list(30));
    fireEvent.change(search()!, { target: { value: "item 29" } });
    view.rerender(list(30, { key: "3" }));
    expect(search()!.value).toBe("");
    expect(screen.getAllByRole("listitem")).toHaveLength(30);
  });
});

describe("A list that folds", () => {
  const fold = (count: number) => <FoldList title="Made-up units" line={`${count} units.`} count={count}><p>The body</p></FoldList>;

  it("starts open when it is short, and does not close when it grows", () => {
    const view = render(fold(5));
    view.rerender(fold(6));
    expect(screen.getByText("The body").closest("[hidden]")).toBeNull();
  });

  it("starts as one line when it is long", () => {
    render(fold(6));
    expect(screen.getByText("6 units.").closest("[hidden]")).toBeNull();
    expect(screen.getByText("The body").closest("[hidden]")).toBeTruthy();
  });
});
