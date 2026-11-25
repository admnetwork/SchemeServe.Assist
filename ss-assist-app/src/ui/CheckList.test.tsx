// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { CheckResult } from "../domain/checks/types";
import { CheckList } from "./CheckList";

const META = { level: "fail", source: "Core.cs:1", title: "A synthetic check" } as const;
const finding = { target: "riskGroups", message: "A synthetic finding." };

function row(title: string): HTMLElement {
  const item = within(screen.getByRole("list", { name: "Checks" })).getByText(title).closest("li");
  if (!item) throw new Error("no check row");
  return item;
}

afterEach(cleanup);

describe("CheckList", () => {
  it("names each toggle with the count and describes it with the check title", () => {
    const results: CheckResult[] = [
      { ...META, id: "a", title: "Check A", state: "failed", findings: [finding] },
      { ...META, id: "b", title: "Check B", state: "failed", findings: [finding, finding] },
    ];
    render(<CheckList results={results} />);
    const one = within(row("Check A")).getByRole("button", { name: "Show 1 finding" });
    const two = within(row("Check B")).getByRole("button", { name: "Show 2 findings" });
    expect(document.getElementById(one.getAttribute("aria-describedby") ?? "")?.textContent).toBe("Check A");
    expect(document.getElementById(two.getAttribute("aria-describedby") ?? "")?.textContent).toBe("Check B");
  });

  it("shows the level as Fail or Warn", () => {
    render(
      <CheckList
        results={[
          { ...META, id: "a", title: "Check A", state: "passed", findings: [] },
          { ...META, id: "b", title: "Check B", level: "warn", state: "passed", findings: [] },
        ]}
      />,
    );
    expect(within(row("Check A")).getByText("Fail")).toBeTruthy();
    expect(within(row("Check B")).getByText("Warn")).toBeTruthy();
  });

  it("shows no toggle for a failed result with zero findings", () => {
    render(<CheckList results={[{ ...META, id: "a", state: "failed", findings: [] }]} />);
    expect(within(row(META.title)).queryByRole("button")).toBeNull();
    expect(within(row(META.title)).getByText("Failed")).toBeTruthy();
  });

  it("marks a row that was not evaluated with its own class", () => {
    render(<CheckList results={[{ ...META, id: "a", state: "not evaluated", findings: [], reason: "Not read." }]} />);
    expect(row(META.title).className).toMatch(/\bcheck-row--not-evaluated\b/);
  });
});
