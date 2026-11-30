// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { showFactRow } from "./show-fact";

// Task 9s: the fact link of a reason line opens the page group of the fact and moves the focus to its row.

afterEach(() => {
  document.body.innerHTML = "";
});

describe("showFactRow", () => {
  it("opens the page group of the fact and focuses the first control of its row", () => {
    document.body.innerHTML = `
      <details><summary>Page 1</summary><ul>
        <li data-fact-id="f1"><button type="button">Show f1</button></li>
        <li data-fact-id="f2"><button type="button">Show f2</button></li>
      </ul></details>`;
    showFactRow("f2", vi.fn());
    expect(document.querySelector("details")?.open).toBe(true);
    expect(document.activeElement?.textContent).toBe("Show f2");
  });

  it("announces that the fact is not shown when it has no row (review O3)", () => {
    document.body.innerHTML = `<details><summary>Page 1</summary></details>`;
    const announce = vi.fn();
    showFactRow("f9", announce);
    expect(document.querySelector("details")?.open).toBe(false);
    expect(announce).toHaveBeenCalledWith("The fact is not shown in the review.");
  });

  it("falls back to the issue row of the fact when no mapped row has it (review O3)", () => {
    document.body.innerHTML = `
      <ul><li data-issue-fact-id="f3"><button type="button">Mark f3</button></li></ul>
      <details><summary>Page 1</summary><ul><li data-fact-id="f1"><button type="button">Show f1</button></li></ul></details>`;
    const announce = vi.fn();
    showFactRow("f3", announce);
    expect(document.activeElement?.textContent).toBe("Mark f3");
    expect(announce).not.toHaveBeenCalled();
  });

  it("prefers the mapped row to an issue row", () => {
    document.body.innerHTML = `
      <ul><li data-issue-fact-id="f1"><button type="button">Mark f1</button></li></ul>
      <details><summary>Page 1</summary><ul><li data-fact-id="f1"><button type="button">Show f1</button></li></ul></details>`;
    showFactRow("f1", vi.fn());
    expect(document.activeElement?.textContent).toBe("Show f1");
  });
});
