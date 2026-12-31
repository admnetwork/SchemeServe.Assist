// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { EmptyProposal, StartingPoints } from "./StartingPoints";
import { ShowInSubmission } from "./ingest/ShowInSubmission";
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
    fireEvent.pointerDown(conversation, { clientX: 340, pointerId: 1, button: 0, buttons: 1 });
    fireEvent.pointerMove(conversation, { clientX: 360, pointerId: 1, buttons: 1 });
    expect(valueNow(conversation)).toBe(360);
    fireEvent.pointerMove(conversation, { clientX: 0, pointerId: 1, buttons: 1 });
    expect(valueNow(conversation)).toBe(300);
    fireEvent.pointerMove(conversation, { clientX: 3000, pointerId: 1, buttons: 1 });
    // 1440 - 400 - 480 = 560.
    expect(valueNow(conversation)).toBe(560);
    fireEvent.pointerUp(conversation, { clientX: 3000, pointerId: 1 });
    fireEvent.pointerMove(conversation, { clientX: 0, pointerId: 1, buttons: 1 });
    expect(valueNow(conversation)).toBe(560);
  });

  it("stops the drag when the pointer has no button down", () => {
    renderWorkspace(1440);
    const conversation = divider("Resize conversation panel");
    fireEvent.pointerDown(conversation, { clientX: 340, pointerId: 1, button: 0, buttons: 1 });
    fireEvent.pointerMove(conversation, { clientX: 360, pointerId: 1, buttons: 0 });
    expect(valueNow(conversation)).toBe(340);
  });

  it("stops the drag when the divider loses the pointer capture", () => {
    renderWorkspace(1440);
    const conversation = divider("Resize conversation panel");
    fireEvent.pointerDown(conversation, { clientX: 340, pointerId: 1, button: 0, buttons: 1 });
    fireEvent.lostPointerCapture(conversation, { pointerId: 1 });
    fireEvent.pointerMove(conversation, { clientX: 360, pointerId: 1, buttons: 1 });
    expect(valueNow(conversation)).toBe(340);
  });

  it("names the panel that each divider controls", () => {
    renderWorkspace(1440);
    const conversationPanel = screen.getByRole("region", { name: "Conversation" });
    const contextPanel = screen.getByRole("region", { name: "Context" });
    expect(conversationPanel.id).not.toBe("");
    expect(divider("Resize conversation panel").getAttribute("aria-controls")).toBe(conversationPanel.id);
    expect(divider("Resize context panel").getAttribute("aria-controls")).toBe(contextPanel.id);
  });

  it("keeps the proposal at 480 or more at 1100 with large stored sizes", () => {
    const { storage } = memoryStorage({ [PANEL_SIZES_KEY]: JSON.stringify({ conversation: 2000, context: 2000 }) });
    renderWorkspace(1100, storage);
    const conversation = valueNow(divider("Resize conversation panel"));
    const context = valueNow(divider("Resize context panel"));
    expect(conversation).toBeGreaterThanOrEqual(300);
    expect(context).toBeGreaterThanOrEqual(320);
    expect(1100 - conversation - context).toBeGreaterThanOrEqual(480);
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

  it("writes the sizes on pointer up, not on each move", () => {
    const { storage, writes } = memoryStorage();
    renderWorkspace(1440, storage);
    const conversation = divider("Resize conversation panel");
    fireEvent.pointerDown(conversation, { clientX: 340, pointerId: 1, button: 0, buttons: 1 });
    fireEvent.pointerMove(conversation, { clientX: 350, pointerId: 1, buttons: 1 });
    fireEvent.pointerMove(conversation, { clientX: 370, pointerId: 1, buttons: 1 });
    expect(writes).toHaveLength(0);
    fireEvent.pointerUp(conversation, { clientX: 370, pointerId: 1 });
    expect(writes).toHaveLength(1);
    expect(JSON.parse(writes[0][1])).toEqual({ conversation: 370, context: 400 });
  });

  it("writes the moved panel only and keeps the stored size of the other panel", () => {
    const { storage, writes } = memoryStorage({
      [PANEL_SIZES_KEY]: JSON.stringify({ conversation: 900, context: 400 }),
    });
    renderWorkspace(1440, storage);
    // 900 does not fit: 1440 - 320 - 480 = 640. The context gets its minimum, 320.
    const conversation = divider("Resize conversation panel");
    expect(valueNow(conversation)).toBe(640);
    press(conversation, "ArrowLeft");
    expect(JSON.parse(writes[writes.length - 1][1])).toEqual({ conversation: 624, context: 400 });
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

// The rules view gives a source count. Below 1000 the Context panel then collapses to its rail first.
// Design note "rulesview" in canvas.json, narrow width item 2, and artboard R09a.
describe("Workspace with the Context rail", () => {
  function renderWithRail(width: number, sources = 4, notRead = 0) {
    return render(
      <Workspace
        width={width}
        storage={memoryStorage().storage}
        conversation={<p>Greeting text</p>}
        composer={<textarea aria-label="Message to Assist" disabled />}
        lastReply="Greeting text"
        messageCount={1}
        context={<p>Rule sources</p>}
        contextRail={{ sources, notRead }}
        proposal={<button type="button">Under the panel</button>}
      />,
    );
  }

  function railButton(sources = 4) {
    return screen.getByRole("button", { name: `Open context panel: ${plural(sources)}` });
  }

  function plural(count: number) {
    return `${count} source${count === 1 ? "" : "s"}`;
  }

  it("shows the Context rail at 990 with the rules view open", () => {
    renderWithRail(990);
    expect(railButton().getAttribute("aria-expanded")).toBe("false");
    expect(screen.getByText("Context, 4 sources")).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Context" })).toBeNull();
    expect(screen.queryByText("Rule sources")).toBeNull();
    expect(screen.queryByRole("separator", { name: "Resize context panel" })).toBeNull();
    expect(within(screen.getByRole("region", { name: "Proposal" })).getByRole("button", { name: "Under the panel" })).toBeTruthy();
  });

  it("opens Context over the view with one press, and closes it with a second press", () => {
    renderWithRail(990);
    fireEvent.click(railButton());
    expect(railButton().getAttribute("aria-expanded")).toBe("true");
    const context = screen.getByRole("region", { name: "Context" });
    expect(within(context).getByText("Rule sources")).toBeTruthy();
    expect(railButton().getAttribute("aria-controls")).toBe(context.id);
    expect(context.className).toMatch(/\bpanel--context-over\b/);
    // The view stays under the open panel.
    expect(within(screen.getByRole("region", { name: "Proposal" })).getByRole("button", { name: "Under the panel" })).toBeTruthy();
    fireEvent.click(railButton());
    expect(railButton().getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("region", { name: "Context" })).toBeNull();
  });

  it("closes Context on Escape and moves focus to the rail button", () => {
    renderWithRail(990);
    fireEvent.click(railButton());
    const context = screen.getByRole("region", { name: "Context" });
    fireEvent.keyDown(within(context).getByText("Rule sources"), { key: "Escape" });
    expect(screen.queryByRole("region", { name: "Context" })).toBeNull();
    expect(railButton().getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(railButton());
  });

  it("closes Context on Escape from the rail button", () => {
    renderWithRail(990);
    fireEvent.click(railButton());
    fireEvent.keyDown(railButton(), { key: "Escape" });
    expect(screen.queryByRole("region", { name: "Context" })).toBeNull();
    expect(document.activeElement).toBe(railButton());
  });

  it("closes Context when focus leaves the rail and the panel", () => {
    renderWithRail(990);
    fireEvent.click(railButton());
    const outside = screen.getByRole("button", { name: "Under the panel" });
    fireEvent.focusOut(railButton(), { relatedTarget: outside });
    expect(screen.queryByRole("region", { name: "Context" })).toBeNull();
  });

  it("keeps Context open when focus moves from the rail into the panel", () => {
    renderWithRail(990);
    fireEvent.click(railButton());
    const context = screen.getByRole("region", { name: "Context" });
    fireEvent.focusOut(railButton(), { relatedTarget: context });
    expect(screen.getByRole("region", { name: "Context" })).toBeTruthy();
  });

  it("closes Context when focus leaves the panel for the view under it", () => {
    render(
      <Workspace
        width={990}
        storage={memoryStorage().storage}
        conversation={null}
        composer={null}
        messageCount={0}
        context={<button type="button">In the panel</button>}
        contextRail={{ sources: 4, notRead: 0 }}
        proposal={<button type="button">Under the panel</button>}
      />,
    );
    fireEvent.click(railButton());
    const inside = screen.getByRole("button", { name: "In the panel" });
    inside.focus();
    fireEvent.focusOut(inside, { relatedTarget: screen.getByRole("button", { name: "Under the panel" }) });
    expect(screen.queryByRole("region", { name: "Context" })).toBeNull();
  });

  it("opens the rail for Show in the submission, and Escape closes it", () => {
    const onSelect = vi.fn();
    render(
      <Workspace width={990} storage={null} conversation={null} composer={null} messageCount={0} context={<p>The text</p>} contextRail={{ sources: 4, notRead: 0 }} proposal={<ShowInSubmission onSelect={onSelect} />} />,
    );
    const opener = screen.getByRole("button", { name: "Show in the submission" });
    opener.focus();
    fireEvent.click(opener);
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(screen.getByText("The text")).toBeTruthy();
    expect(document.activeElement).toBe(railButton());
    fireEvent.keyDown(railButton(), { key: "Escape" });
    expect(screen.queryByText("The text")).toBeNull();
    // The focus goes back to the control that opened Context. A press on the rail button gives it back to that button.
    expect(document.activeElement).toBe(opener);
    fireEvent.click(railButton());
    fireEvent.keyDown(railButton(), { key: "Escape" });
    expect(document.activeElement).toBe(railButton());
  });

  it("adds the not-read count to the name of the rail button only", () => {
    renderWithRail(990, 2, 1);
    expect(screen.getByRole("button", { name: "Open context panel: 2 sources, 1 not read" })).toBeTruthy();
    expect(screen.getByText("Context, 2 sources")).toBeTruthy();
  });

  it("hides the part number of the rail from screen readers", () => {
    const { container } = renderWithRail(990);
    expect(container.querySelector(".context-rail .part-number")!.getAttribute("aria-hidden")).toBe("true");
  });

  it("says 1 source for one source", () => {
    renderWithRail(990, 1);
    expect(railButton(1)).toBeTruthy();
    expect(screen.getByText("Context, 1 source")).toBeTruthy();
  });

  it("keeps the Context panel and its divider at 1000 with the rules view open", () => {
    renderWithRail(1000);
    expect(screen.queryByRole("button", { name: /^Open context panel/ })).toBeNull();
    expect(within(screen.getByRole("region", { name: "Context" })).getByText("Rule sources")).toBeTruthy();
    expect(screen.getByRole("separator", { name: "Resize context panel" })).toBeTruthy();
  });

  it.each([760, 600])("keeps the rail at %i, and does not stack Context above the view", (width) => {
    renderWithRail(width);
    expect(railButton()).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Context" })).toBeNull();
  });

  it("keeps the slice 1 behaviour at 990 with a proposal open", () => {
    renderWorkspace(990);
    expect(screen.queryByRole("button", { name: /^Open context panel/ })).toBeNull();
    const proposal = screen.getByRole("region", { name: "Proposal" });
    const context = screen.getByRole("region", { name: "Context" });
    expect(proposal.contains(context)).toBe(false);
    expect(within(context).getByText("Nothing read yet.")).toBeTruthy();
    expect(screen.getByRole("separator", { name: "Resize context panel" })).toBeTruthy();
  });
});

describe("Empty proposal", () => {
  it("shows five inactive starting points, each with the note", () => {
    render(<StartingPoints />);
    const cards = screen.getAllByRole("button");
    expect(cards).toHaveLength(5);
    for (const card of cards) {
      expect(card.hasAttribute("disabled")).toBe(true);
      expect(within(card).getByText("Comes in a later slice")).toBeTruthy();
    }
    expect(screen.getByRole("button", { name: /Change a scheme/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Renew a policy/ })).toBeTruthy();
  });

  it("shows one build card for both sources, in the second place, and names both", () => {
    let picked = 0;
    render(<StartingPoints onBuild={() => picked++} />);
    const builds = screen.getAllByRole("button", { name: /Build/ });
    expect(builds).toHaveLength(1);
    expect(screen.getAllByRole("button")[1]).toBe(builds[0]);
    expect(builds[0].hasAttribute("disabled")).toBe(false);
    expect(within(builds[0]).getByText("Drop an Acturis workbook or a written specification. Starts with no scheme open.")).toBeTruthy();
    fireEvent.click(builds[0]);
    expect(picked).toBe(1);
  });

  it("makes the submission card active with onSubmission, and calls it on a click", () => {
    let picked = 0;
    render(<StartingPoints onSubmission={() => picked++} />);
    const card = screen.getByRole("button", { name: /Quote a case from a submission/ });
    expect(card.hasAttribute("disabled")).toBe(false);
    expect(within(card).queryByText("Comes in a later slice")).toBeNull();
    fireEvent.click(card);
    expect(picked).toBe(1);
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
