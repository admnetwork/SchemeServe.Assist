// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Composer } from "./Composer";

function Page() {
  const [draft, setDraft] = useState("");
  return <Composer draft={draft} busy={false} onDraft={setDraft} onSend={() => setDraft("")} />;
}

const box = () => screen.getByRole<HTMLTextAreaElement>("textbox", { name: "Message to Assist" });

// jsdom has no layout. So the height of the text comes from its lines, 20 px each.
function fakeLayout() {
  vi.spyOn(Element.prototype, "scrollHeight", "get").mockImplementation(function (this: Element) {
    if (!(this instanceof HTMLTextAreaElement)) return 0;
    // A box with a fixed height never gives less than that height. The code must set it free first.
    const fixed = this.style.height === "auto" ? 0 : Number.parseFloat(this.style.height || "0");
    return Math.max(fixed, this.value.split("\n").length * 20);
  });
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("the height of the message box", () => {
  it("grows with a long paste, and gets small again after Send", () => {
    // jsdom says that it has field-sizing. This browser does not.
    vi.stubGlobal("CSS", { supports: () => false });
    fakeLayout();
    render(<Page />);
    fireEvent.change(box(), { target: { value: "line\n".repeat(11) } });
    expect(box().style.height).toBe("240px");
    fireEvent.keyDown(box(), { key: "Enter" });
    expect(box().value).toBe("");
    expect(box().style.height).toBe("20px");
  });

  it("leaves the height to the style sheet in a browser that has field-sizing", () => {
    vi.stubGlobal("CSS", { supports: (name: string, value: string) => name === "field-sizing" && value === "content" });
    fakeLayout();
    render(<Page />);
    fireEvent.change(box(), { target: { value: "line\n".repeat(11) } });
    expect(box().style.height).toBe("");
  });
});
