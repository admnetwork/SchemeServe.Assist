// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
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
    showFactRow("f2");
    expect(document.querySelector("details")?.open).toBe(true);
    expect(document.activeElement?.textContent).toBe("Show f2");
  });

  it("does nothing for a fact with no row", () => {
    document.body.innerHTML = `<details><summary>Page 1</summary></details>`;
    showFactRow("f9");
    expect(document.querySelector("details")?.open).toBe(false);
  });
});
