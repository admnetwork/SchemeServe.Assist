// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { EmptyProposal, StartingPoints } from "./StartingPoints";
import { PANEL_SIZES_KEY, Workspace, type PanelStorage } from "./Workspace";

// A storage double. It keeps the values in a map and records each write.
function memoryStorage(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial));
  const writes: Array<[string, string]> = [];
  const storage: PanelStorage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => {
      writes.push([key, value]);
      values.set(key, value);
    },
  };
  return { storage, writes, values };
}

const failingStorage: PanelStorage = {
  getItem: () => {
    throw new Error("storage blocked");
  },
  setItem: () => {
    throw new Error("storage blocked");
  },
};

function renderWorkspace(width: number | undefined, storage: PanelStorage = memoryStorage().storage) {
  return render(
    <Workspace
      width={width}
      storage={storage}
      conversation={<p>Greeting text</p>}
      composer={<textarea aria-label="Message to Assist" disabled />}
      lastReply="Greeting text"
      messageCount={1}
      context={<p>Nothing read yet.</p>}
      proposal={<p>Proposal content</p>}
    />,
  );
}

function divider(name: string) {
  return screen.getByRole("separator", { name });
}

function valueNow(element: HTMLElement): number {
  return Number(element.getAttribute("aria-valuenow"));
}

function press(element: HTMLElement, key: string, times = 1) {
  for (let i = 0; i < times; i++) fireEvent.keyDown(element, { key });
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Workspace at 1440", () => {
  it("shows three panels with the default sizes", () => {
    renderWorkspace(1440);
    expect(screen.getByRole("region", { name: "Conversation" })).toBeTruthy();
    expect(screen.getByRole("region", { name: "Context" })).toBeTruthy();
    expect(screen.getByRole("region", { name: "Proposal" })).toBeTruthy();
    const conversation = divider("Resize conversation panel");
    const context = divider("Resize context panel");
    expect(conversation.getAttribute("aria-orientation")).toBe("vertical");
    expect(valueNow(conversation)).toBe(340);
    expect(valueNow(context)).toBe(400);
    expect(conversation.getAttribute("aria-valuemin")).toBe("300");
    expect(context.getAttribute("aria-valuemin")).toBe("320");
  });

  it("moves a divider 16px for each arrow key", () => {
    renderWorkspace(1440);
    const context = divider("Resize context panel");
    press(context, "ArrowRight");
    expect(valueNow(context)).toBe(416);
    press(context, "ArrowLeft", 2);
    expect(valueNow(context)).toBe(384);
  });

  it("keeps every panel at or above its minimum with arrow keys", () => {
    renderWorkspace(1440);
    const conversation = divider("Resize conversation panel");
    const context = divider("Resize context panel");
    press(conversation, "ArrowLeft", 10);
    expect(valueNow(conversation)).toBe(300);
    press(context, "ArrowLeft", 10);
    expect(valueNow(context)).toBe(320);
    press(context, "ArrowRight", 100);
    // The proposal keeps 480: 1440 - 300 - 480 = 660.
    expect(valueNow(context)).toBe(660);
    expect(Number(context.getAttribute("aria-valuemax"))).toBe(660);
    press(conversation, "ArrowRight", 100);
    expect(valueNow(conversation)).toBe(300);
  });

  it("keeps every panel at or above its minimum when a divider is dragged", () => {
    renderWorkspace(1440);
    const conversation = divider("Resize conversation panel");
    fireEvent.pointerDown(conversation, { clientX: 340, pointerId: 1, button: 0 });
    fireEvent.pointerMove(conversation, { clientX: 360, pointerId: 1 });
    expect(valueNow(conversation)).toBe(360);
    fireEvent.pointerMove(conversation, { clientX: 0, pointerId: 1 });
    expect(valueNow(conversation)).toBe(300);
    fireEvent.pointerMove(conversation, { clientX: 3000, pointerId: 1 });
    // 1440 - 400 - 480 = 560.
    expect(valueNow(conversation)).toBe(560);
    fireEvent.pointerUp(conversation, { clientX: 3000, pointerId: 1 });
    fireEvent.pointerMove(conversation, { clientX: 0, pointerId: 1 });
    expect(valueNow(conversation)).toBe(560);
  });
});

describe("Workspace sizes in storage", () => {
  it("reads the stored sizes", () => {
    const { storage } = memoryStorage({ [PANEL_SIZES_KEY]: JSON.stringify({ conversation: 420, context: 360 }) });
    renderWorkspace(1440, storage);
    expect(valueNow(divider("Resize conversation panel"))).toBe(420);
    expect(valueNow(divider("Resize context panel"))).toBe(360);
  });

  it("writes only numbers under one key", () => {
    const { storage, writes } = memoryStorage();
    renderWorkspace(1440, storage);
    press(divider("Resize context panel"), "ArrowRight");
    expect(writes.length).toBeGreaterThan(0);
    for (const [key, value] of writes) {
      expect(key).toBe(PANEL_SIZES_KEY);
      const parsed = JSON.parse(value) as Record<string, unknown>;
      expect(Object.keys(parsed).sort()).toEqual(["context", "conversation"]);
      for (const item of Object.values(parsed)) expect(typeof item).toBe("number");
    }
    expect(JSON.parse(writes[writes.length - 1][1])).toEqual({ conversation: 340, context: 416 });
  });

  it("falls back to the defaults when a read fails", () => {
    renderWorkspace(1440, failingStorage);
    expect(valueNow(divider("Resize conversation panel"))).toBe(340);
    expect(valueNow(divider("Resize context panel"))).toBe(400);
  });

  it("keeps working when a write fails", () => {
    renderWorkspace(1440, failingStorage);
    const context = divider("Resize context panel");
    press(context, "ArrowRight");
    expect(valueNow(context)).toBe(416);
  });

  it.each([
    ["not JSON", "{"],
    ["text values", JSON.stringify({ conversation: "wide", context: "400" })],
    ["values below the minimum", JSON.stringify({ conversation: 10, context: -5 })],
    ["an array", JSON.stringify([1, 2])],
  ])("falls back to the defaults for %s", (_name, raw) => {
    const { storage } = memoryStorage({ [PANEL_SIZES_KEY]: raw });
    renderWorkspace(1440, storage);
    expect(valueNow(divider("Resize conversation panel"))).toBe(340);
    expect(valueNow(divider("Resize context panel"))).toBe(400);
  });

  it("falls back to the defaults when localStorage itself throws", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    render(
      <Workspace
        width={1440}
        conversation={null}
        composer={null}
        messageCount={0}
        context={null}
        proposal={null}
      />,
    );
    const context = divider("Resize context panel");
    expect(valueNow(context)).toBe(400);
    press(context, "ArrowRight");
    expect(valueNow(context)).toBe(416);
  });
});

describe("Workspace collapse", () => {
  it("turns the conversation into a dock below 1100", () => {
    renderWorkspace(1000);
    expect(screen.queryByRole("separator", { name: "Resize conversation panel" })).toBeNull();
    const dock = screen.getByRole("region", { name: "Conversation" });
    expect(dock.className).toMatch(/\bdock\b/);
    expect(within(dock).getByRole("button", { name: "Conversation, 1 message" })).toBeTruthy();
    expect(within(dock).getByText("Greeting text")).toBeTruthy();
    expect(within(dock).getByRole("textbox", { name: "Message to Assist" })).toBeTruthy();
    // Context stays beside the proposal.
    const proposal = screen.getByRole("region", { name: "Proposal" });
    const context = screen.getByRole("region", { name: "Context" });
    expect(proposal.contains(context)).toBe(false);
    expect(screen.getByRole("separator", { name: "Resize context panel" })).toBeTruthy();
  });

  it("stacks the context above the proposal content below 800", () => {
    renderWorkspace(760);
    expect(screen.queryAllByRole("separator")).toHaveLength(0);
    const proposal = screen.getByRole("region", { name: "Proposal" });
    const context = within(proposal).getByRole("region", { name: "Context" });
    const content = within(proposal).getByText("Proposal content");
    expect(context.compareDocumentPosition(content) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByRole("textbox", { name: "Message to Assist" })).toBeTruthy();
  });

  it("marks the workspace narrow below 640", () => {
    const { container } = renderWorkspace(600);
    const workspace = container.querySelector(".workspace")!;
    expect(workspace.className).toMatch(/\bnarrow\b/);
  });

  it("does not mark the workspace narrow at 760", () => {
    const { container } = renderWorkspace(760);
    expect(container.querySelector(".workspace")!.className).not.toMatch(/\bnarrow\b/);
  });

  it.each([1440, 1000, 760, 600, 320])("shows the proposal at %i", (width) => {
    renderWorkspace(width);
    expect(within(screen.getByRole("region", { name: "Proposal" })).getByText("Proposal content")).toBeTruthy();
  });

  it("follows the width of the workspace element", () => {
    let report: ((width: number) => void) | undefined;
    class FakeResizeObserver {
      constructor(callback: ResizeObserverCallback) {
        report = (width) =>
          callback([{ contentRect: { width } } as ResizeObserverEntry], this as unknown as ResizeObserver);
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    }
    vi.stubGlobal("ResizeObserver", FakeResizeObserver);
    renderWorkspace(undefined);
    act(() => report!(1440));
    expect(screen.getByRole("separator", { name: "Resize conversation panel" })).toBeTruthy();
    act(() => report!(1000));
    expect(screen.queryByRole("separator", { name: "Resize conversation panel" })).toBeNull();
    expect(screen.getByRole("region", { name: "Conversation" }).className).toMatch(/\bdock\b/);
  });
});

describe("Empty proposal", () => {
  it("shows six inactive starting points, each with the note", () => {
    render(<StartingPoints />);
    const cards = screen.getAllByRole("button");
    expect(cards).toHaveLength(6);
    for (const card of cards) {
      expect(card.hasAttribute("disabled")).toBe(true);
      expect(within(card).getByText("Comes in a later slice")).toBeTruthy();
    }
    expect(screen.getByRole("button", { name: /Change a scheme/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Renew a policy/ })).toBeTruthy();
  });

  it("shows the loop, the four parts and the Confirm rule", () => {
    render(<EmptyProposal />);
    expect(screen.getByRole("heading", { name: "What must happen?" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Every piece of work is the same loop" })).toBeTruthy();
    for (const step of ["1 Load", "2 Act", "3 Apply"]) expect(screen.getByText(step)).toBeTruthy();
    for (const part of ["Context", "Action", "Change", "Result"]) expect(screen.getByText(part)).toBeTruthy();
    expect(screen.getByText("Nothing is written until you press Confirm in part 3. A typed reply never confirms.")).toBeTruthy();
  });
});
