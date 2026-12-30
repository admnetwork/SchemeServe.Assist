// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { leaveWork } from "../../test/leave-work";
import { showBoard } from "../../test/designs/page";
import { LoopStrip } from "./Proposal";
import { focusTitle, PanelHeader } from "./parts/PanelHeader";
import { TopBar } from "./TopBar";
import { Workspace } from "./Workspace";

// The frame of the workspace and the parts that each panel shares (slice 19 Task 3). The ids are those of
// design/DIFFERENCES.md. Synthetic data only.

vi.mock("../client/retry", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../client/retry")>();
  return { ...actual, pacedReads: (api: Parameters<typeof actual.pacedReads>[0]) => actual.pacedReads(api, { pauseMs: 0 }) };
});

let close: (() => void) | undefined;

afterEach(() => {
  close?.();
  close = undefined;
  cleanup();
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

async function board(id: string, width?: number) {
  if (width !== undefined) vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, width, 800));
  const shown = await showBoard(document.body.appendChild(document.createElement("div")), id);
  close = shown.close;
}

const region = (name: string) => screen.getByRole("region", { name });
const BOARD_TIME = { timeout: 30_000 };

describe("F1: the band above Context and the panel", () => {
  function workspace(hidden = false) {
    return render(
      <Workspace
        width={1440}
        storage={null}
        conversation={<p>Talk</p>}
        composer={<textarea />}
        messageCount={0}
        context={<p>Sources</p>}
        proposal={
          <article>
            <PanelHeader hidden={hidden}>
              <h1>Synthetic title</h1>
            </PanelHeader>
            <p>Synthetic body</p>
          </article>
        }
      />,
    );
  }

  it("holds the header of the panel, inside the Proposal region and out of its scroll box", () => {
    const { container } = workspace();
    const title = within(region("Proposal")).getByRole("heading", { name: "Synthetic title" });
    expect(container.querySelector(".panel-band")!.contains(title)).toBe(true);
    expect(screen.getByText("Synthetic body").closest(".panel-band")).toBeNull();
  });

  it("hides the header of a panel that stays open behind another panel", () => {
    workspace(true);
    expect(screen.queryByRole("heading", { name: "Synthetic title" })).toBeNull();
  });

  it("keeps the header in its place when a panel shows with no workspace", () => {
    render(
      <article aria-label="Alone">
        <PanelHeader>
          <h1>Synthetic title</h1>
        </PanelHeader>
      </article>,
    );
    expect(within(screen.getByRole("article")).getByRole("heading", { name: "Synthetic title" })).toBeTruthy();
  });

  it("shows an icon for the state of each stage", () => {
    render(
      <LoopStrip
        stages={[
          { name: "Load", status: "5 sources read", done: true, current: false },
          { name: "Act", status: "2 not resolved", done: false, current: true, state: "blocked" },
          { name: "Apply", status: "nothing to apply", done: false, current: false },
        ]}
      />,
    );
    const states = within(screen.getByRole("list", { name: "The loop" }))
      .getAllByRole("listitem")
      .map((item) => item.querySelector("[data-state]")?.getAttribute("data-state"));
    expect(states).toEqual(["done", "blocked", "none"]);
  });

  it("gives the export its strip", BOARD_TIME, async () => {
    await board("E03");
    const strip = within(region("Proposal")).getByRole("list", { name: "The loop" });
    expect(within(strip).getAllByRole("listitem").map((item) => item.textContent)).toEqual(["1 Load9 reads done", "2 Actno change asked for", "3 Applynothing to apply"]);
  });
});

describe("F7: the sources of Context", () => {
  it("shows what was not read in one card", BOARD_TIME, async () => {
    await board("E10");
    const context = within(region("Context"));
    const card = context.getByText("Not read").closest("li")!;
    expect(within(card).getAllByRole("listitem")).toHaveLength(3);
  });

  it("gives each source an icon and its id, and opens it with a press on its row", BOARD_TIME, async () => {
    await board("E03");
    const context = within(region("Context"));
    expect(context.getByText("what was read")).toBeTruthy();
    const row = context.getByText("Question set, saved").closest("li")!;
    expect(within(row).getByText("4821")).toBeTruthy();
    expect(row.querySelector(".source-row__icon")).not.toBeNull();
    const press = within(row).getByRole("button", { name: "Show Question set, saved" });
    expect(press.contains(within(row).getByText("Question set, saved"))).toBe(true);
    expect(press.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(press);
    expect(within(row).getByRole("button", { name: "Hide Question set, saved" }).getAttribute("aria-expanded")).toBe("true");
  });
});

describe("F7: the facts of a source", () => {
  it("opens with a press on the id, but not when the press selects the text", BOARD_TIME, async () => {
    await board("E03");
    const row = within(region("Context")).getByText("Question set, saved").closest("li")!;
    const id = within(row).getByText("4821");
    const isOpen = () => within(row).getByRole("button", { name: /^(Show|Hide) Question set, saved$/ }).getAttribute("aria-expanded");
    fireEvent.click(id);
    expect(isOpen()).toBe("true");
    window.getSelection()!.selectAllChildren(id);
    fireEvent.click(id);
    expect(isOpen()).toBe("true");
    window.getSelection()!.removeAllRanges();
  });
});

describe("F8: Context below 1000 pixels", () => {
  it("comes after the band and before the panel in the order of Tab", BOARD_TIME, async () => {
    await board("E18b", 960);
    fireEvent.click(screen.getByRole("button", { name: /^Open context panel: / }));
    const isBefore = (first: Element, second: Element) => (first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
    const places = [document.querySelector(".panel-band")!, document.querySelector(".context-rail")!, region("Context"), document.querySelector(".panel__scroll")!];
    for (const [index, place] of places.slice(1).entries()) expect(isBefore(places[index]!, place)).toBe(true);
  });

  it.each(["E18a", "E18b"])("folds to the rail in %s", BOARD_TIME, async (id) => {
    await board(id, 960);
    expect(screen.queryByRole("region", { name: "Context" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^Open context panel: / }));
    expect(region("Context")).toBeTruthy();
  });
});

describe("the start of a panel", () => {
  const scroll = () => document.querySelector<HTMLElement>(".panel__scroll")!;

  function view(key: string, title = "Synthetic title") {
    return (
      <Workspace
        width={1440}
        storage={null}
        conversation={<p>Talk</p>}
        composer={<textarea />}
        messageCount={0}
        viewKey={key}
        proposal={
          <PanelHeader>
            <h1 tabIndex={-1}>{title}</h1>
          </PanelHeader>
        }
      />
    );
  }

  it("shows the top of a new view, and of another proposal, and keeps the place inside one view", () => {
    const { rerender } = render(view("proposal:a"));
    scroll().scrollTop = 300;
    rerender(view("proposal:a", "Another state of it"));
    expect(scroll().scrollTop).toBe(300);
    rerender(view("proposal:b"));
    expect(scroll().scrollTop).toBe(0);
  });

  it("shows the top of the panel when its title gets the focus", () => {
    render(view("export"));
    scroll().scrollTop = 300;
    const title = screen.getByRole("heading", { name: "Synthetic title" });
    focusTitle(title);
    expect(document.activeElement).toBe(title);
    expect(scroll().scrollTop).toBe(0);
  });

  it.each(["Start", "Add a submission", "Compare versions"])("shows the top after a press on %s", BOARD_TIME, async (name) => {
    await board("E03");
    scroll().scrollTop = 300;
    fireEvent.click(screen.getByRole("button", { name }));
    leaveWork();
    await waitFor(() => expect(screen.queryByRole("heading", { name: /^Export / })).toBeNull());
    expect(scroll().scrollTop).toBe(0);
  });
});

describe("F9: a view with nothing to read", () => {
  it.each(["Main", "E07"])("has no Context column in %s", BOARD_TIME, async (id) => {
    await board(id);
    expect(screen.queryByRole("region", { name: "Context" })).toBeNull();
    expect(screen.queryByRole("separator", { name: "Resize context panel" })).toBeNull();
  });
});

describe("F11: a message of the conversation", () => {
  it("shows its time", BOARD_TIME, async () => {
    await board("Main");
    const log = within(screen.getByRole("log", { name: "Messages" }));
    expect(log.getByText(/^\d\d:\d\d$/)).toBeTruthy();
  });
});

describe("F13: the subject bar", () => {
  it("marks the open job", BOARD_TIME, async () => {
    await board("E03");
    const marked = screen.getAllByRole("button").filter((button) => button.closest(".subject-bar") && button.getAttribute("aria-current") === "true");
    expect(marked.map((button) => button.textContent)).toEqual(["Export"]);
  });
});

describe("P8: the product name", () => {
  it("does the same as Start", BOARD_TIME, async () => {
    await board("E01");
    fireEvent.click(screen.getByRole("button", { name: "SchemeServe Assist" }));
    await waitFor(() => expect(screen.getByRole("heading", { name: "What must happen?" })).toBeTruthy());
    expect(screen.queryByRole("group", { name: "Open scheme" })).toBeNull();
  });

  it("is off with its reason while Start is off", () => {
    const go = vi.fn();
    render(<TopBar identity={{ mode: "own", environment: "dev", accountId: 7, revision: 1 } as never} home={{ go, off: "Assist is busy." }} />);
    const name = screen.getByRole("button", { name: "SchemeServe Assist" });
    fireEvent.click(name);
    expect(go).not.toHaveBeenCalled();
    expect(name.getAttribute("aria-disabled")).toBe("true");
    expect(name.title).toBe("Assist is busy.");
  });
});
