// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import layoutCss from "./layout.css?raw";
import { Divider } from "./Divider";

afterEach(cleanup);

// The body of the first rule whose selector list is exactly this selector.
function rule(css: string, selector: string): string {
  const match = new RegExp(`(?:^|\\n)${selector.replace(/[.*]/g, "\\$&")}\\s*\\{([^}]*)\\}`).exec(css);
  return match ? match[1] : "";
}

// James's Safari showed empty space below the workspace (slice 2a, S.3).
describe("workspace height", () => {
  it("does not depend on :has()", () => {
    expect(layoutCss.length).toBeGreaterThan(0);
    expect(layoutCss).not.toContain(":has(");
  });

  it("gives the workspace app the window height, with 100vh before 100dvh", () => {
    const body = rule(layoutCss, ".app--workspace");
    const vh = body.search(/height:\s*100vh/);
    const dvh = body.search(/height:\s*100dvh/);
    expect(vh).toBeGreaterThanOrEqual(0);
    expect(dvh).toBeGreaterThan(vh);
  });
});

// Slice 13 Task 11. The dock scrolls when the open data question does not fit. The conversation must not shrink to nothing.
describe("the dock", () => {
  it("keeps a height for the conversation, and scrolls", () => {
    expect(rule(layoutCss, ".dock")).toMatch(/overflow-y:\s*auto/);
    expect(rule(layoutCss, ".dock__messages")).toMatch(/min-height:\s*[1-9]\d+px/);
  });
});

// Slice 13 Task 23. An open form must not push the conversation out of view, and its scroll area must not cut a focus ring.
describe("an open form in the conversation panel", () => {
  it("keeps a height for the conversation, and lets the form scroll", () => {
    expect(rule(layoutCss, ".panel--conversation .panel__body")).toMatch(/min-height:\s*1\d\dpx/);
    for (const box of [".panel--conversation .panel__footer", ".feedback__fields"]) expect(rule(layoutCss, box)).toMatch(/overflow-y:\s*auto/);
  });

  it("has room for the focus ring of a field", () => {
    expect(rule(layoutCss, ".feedback__fields")).toMatch(/padding:\s*[4-9]px/);
  });
});

// Neither James nor Nic remembered that the panes can change size (slice 2a, S.4).
describe("divider handle", () => {
  function renderDivider() {
    render(<Divider label="Resize context panel" controls="ctx" value={400} min={320} max={800} onChange={() => {}} onCommit={() => {}} />);
    return screen.getByRole("separator", { name: "Resize context panel" });
  }

  it("renders a handle inside the separator, hidden from assistive technology", () => {
    const separator = renderDivider();
    const handle = separator.querySelector(".divider__handle");
    expect(handle).not.toBeNull();
    expect(handle?.getAttribute("aria-hidden")).toBe("true");
  });

  it("styles the handle at rest, not only on hover", () => {
    const body = rule(layoutCss, ".divider__handle");
    expect(body).toMatch(/background/);
    expect(body).toMatch(/border/);
    expect(body).not.toMatch(/display:\s*none|opacity:\s*0\b|visibility:\s*hidden/);
  });
});
