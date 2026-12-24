// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { useRef } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { useFollow } from "./useFollow";

function List() {
  const list = useRef<HTMLOListElement>(null);
  useFollow(list, 1, true);
  return (
    <div className="panel__body">
      <ol ref={list} />
    </div>
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("keeps the end in view when the message box grows and the conversation gets less room", () => {
  const watched: Element[] = [];
  let resized = () => {};
  vi.stubGlobal("ResizeObserver", class {
    constructor(callback: () => void) {
      resized = callback;
    }
    observe(element: Element) {
      watched.push(element);
    }
    disconnect() {}
  });
  const { container } = render(<List />);
  const panel = container.querySelector(".panel__body")!;
  expect(watched).toContain(panel);
  Object.defineProperty(panel, "scrollHeight", { value: 900 });
  resized();
  expect(panel.scrollTop).toBe(900);
});
