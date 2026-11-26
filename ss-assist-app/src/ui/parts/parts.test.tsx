// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { ReactElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Source } from "../../domain/proposal";
import { Banner } from "./Banner";
import { ConfirmBox, TYPED_REPLY_NOTE } from "./ConfirmBox";
import { DebugProvider } from "../debug";
import { IssueRow } from "./IssueRow";
import { formatDuration, MethodBadge } from "./MethodBadge";
import { NotReadRow, SourceRow } from "./SourceRow";

afterEach(cleanup);

const userSource: Source = {
  id: "s1",
  name: "Signed-in user",
  environment: "dev",
  path: "/users/self",
  readAt: "2026-11-25T10:00:00Z",
  size: { fields: 4 },
  fields: ["Id", "FirstName", "LastName", "Email"],
};

// Debug on: the API path and the field names show.
function renderDebug(element: ReactElement) {
  return render(
    <DebugProvider available storage={{ getItem: () => "true", setItem: () => {} }}>
      {element}
    </DebugProvider>,
  );
}

describe("SourceRow", () => {
  it("hides the API path and the Field names button with Debug off", () => {
    render(<SourceRow source={userSource} />);
    expect(screen.getByText("Signed-in user")).toBeTruthy();
    expect(screen.getByText("DEV")).toBeTruthy();
    expect(screen.getByText("4 fields")).toBeTruthy();
    expect(screen.queryByText("/users/self")).toBeNull();
    expect(screen.queryByRole("button", { name: "Field names" })).toBeNull();
    expect(screen.queryByText("FirstName")).toBeNull();
  });

  it("shows the name, environment tag, path in mono, time read, and size when closed", () => {
    renderDebug(<SourceRow source={userSource} />);
    expect(screen.getByText("Signed-in user")).toBeTruthy();
    expect(screen.getByText("DEV")).toBeTruthy();
    expect(screen.getByText("/users/self").tagName).toBe("CODE");
    const time = document.querySelector("time");
    expect(time?.getAttribute("datetime")).toBe("2026-11-25T10:00:00Z");
    expect(time?.textContent).toMatch(/^read \d\d:\d\d:\d\d$/);
    expect(screen.getByText("4 fields")).toBeTruthy();
    expect(screen.getByText("FirstName").closest("[hidden]")).not.toBeNull();
  });

  it("shows the field names in mono when open", () => {
    renderDebug(<SourceRow source={userSource} />);
    const toggle = screen.getByRole("button", { name: "Field names" });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByText("FirstName").tagName).toBe("CODE");
    expect(screen.getByText("Email")).toBeTruthy();
  });

  it("keeps the field names in the DOM, hidden, so aria-controls resolves when closed", () => {
    renderDebug(<SourceRow source={userSource} />);
    const toggle = screen.getByRole("button", { name: "Field names" });
    const body = document.getElementById(toggle.getAttribute("aria-controls") ?? "");
    expect(body).not.toBeNull();
    expect(body?.hidden).toBe(true);
    fireEvent.click(toggle);
    expect(body?.hidden).toBe(false);
  });

  it("says that the open source has no field names when the read gave none", () => {
    renderDebug(<SourceRow source={{ ...userSource, fields: undefined }} />);
    fireEvent.click(screen.getByRole("button", { name: "Field names" }));
    expect(screen.getByText("No field names were recorded.")).toBeTruthy();
  });

  it("writes a count of one in the singular", () => {
    render(<SourceRow source={{ ...userSource, size: { fields: 1 } }} />);
    expect(screen.getByText("1 field")).toBeTruthy();
  });

  it("marks a source from live as read only", () => {
    renderDebug(<SourceRow source={{ ...userSource, environment: "live" }} />);
    expect(screen.getByText("Read only")).toBeTruthy();
    expect(screen.getByText("LIVE, read only")).toBeTruthy();
  });

  it("does not mark a source from dev as read only", () => {
    renderDebug(<SourceRow source={userSource} />);
    expect(screen.queryByText("Read only")).toBeNull();
  });

  it("shows the field names under a Field names toggle", () => {
    renderDebug(<SourceRow source={userSource} />);
    const toggle = screen.getByRole("button", { name: "Field names" });
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByText("FirstName")).toBeTruthy();
  });

  it("shows a not read row", () => {
    render(<NotReadRow text="Rules: 212 rules not read." />);
    expect(screen.getByText("Not read")).toBeTruthy();
    expect(screen.getByText("Rules: 212 rules not read.")).toBeTruthy();
  });
});

describe("MethodBadge", () => {
  it("shows the exact model id in mono, and what the task did in plain words, with Debug off", () => {
    render(<MethodBadge method={{ kind: "model", model: "@cf/zai-org/glm-5.3", task: "scheme-edit", durationMs: 6900 }} />);
    expect(screen.getByText("Model")).toBeTruthy();
    expect(screen.getByText("@cf/zai-org/glm-5.3").tagName).toBe("CODE");
    expect(screen.getByText("drafted the change in 6.900 s")).toBeTruthy();
    expect(screen.queryByText("scheme-edit")).toBeNull();
  });

  it("shows the task key and the duration with Debug on", () => {
    renderDebug(<MethodBadge method={{ kind: "model", model: "@cf/zai-org/glm-5.3", task: "echo", durationMs: 120 }} />);
    expect(screen.getByText("echo")).toBeTruthy();
    expect(screen.getByText("0.120 s")).toBeTruthy();
  });

  it("shows code with no model id", () => {
    render(<MethodBadge method={{ kind: "code" }} />);
    expect(screen.getByText("Code")).toBeTruthy();
    expect(screen.queryByText("Model")).toBeNull();
  });

  it("formats whole seconds without decimals", () => {
    expect(formatDuration(6000)).toBe("6 s");
    expect(formatDuration(1200)).toBe("1.200 s");
    expect(formatDuration(0)).toBe("0 s");
  });
});

describe("IssueRow", () => {
  it("shows the title and the reason of an issue that blocks sign-off", () => {
    render(<IssueRow issue={{ id: "validate:live-steps", title: "Live is read only", reason: "A proposal on live must have no steps.", blocking: true }} />);
    expect(screen.getByText("Blocks sign-off")).toBeTruthy();
    expect(screen.getByText("Live is read only")).toBeTruthy();
    expect(screen.getByText("A proposal on live must have no steps.")).toBeTruthy();
  });

  it("shows the Debug detail of an issue only when Debug is on", () => {
    const issue = { id: "x", title: "A synthetic issue", reason: "A synthetic reason.", blocking: true, debug: "$.questionPages: a synthetic detail" };
    const off = render(<IssueRow issue={issue} />);
    expect(screen.queryByText(issue.debug)).toBeNull();
    off.unmount();
    render(
      <DebugProvider available storage={{ getItem: () => "true", setItem: () => {} }}>
        <IssueRow issue={issue} />
      </DebugProvider>,
    );
    expect(screen.getByText(issue.debug).className).toMatch(/\bmono\b/);
  });

  it("does not say that a non-blocking issue blocks sign-off", () => {
    render(<IssueRow issue={{ id: "local:account", title: "Local account", reason: "Local dev mode.", blocking: false }} />);
    expect(screen.queryByText("Blocks sign-off")).toBeNull();
    expect(screen.getByText("Local account")).toBeTruthy();
  });
});

describe("ConfirmBox", () => {
  it("shows a blocked button with the reason and the typed reply note", () => {
    render(<ConfirmBox count={0} environment="dev" state={{ kind: "blocked", reason: "Nothing to confirm" }} />);
    const button = screen.getByRole("button", { name: "Confirm 0 changes on dev" }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(screen.getByText("Nothing to confirm")).toBeTruthy();
    expect(screen.getByText(TYPED_REPLY_NOTE)).toBeTruthy();
    expect(TYPED_REPLY_NOTE).toBe("A typed reply never confirms. This button is the only thing that writes.");
  });

  it("names the count in the singular and the environment in mono", () => {
    render(<ConfirmBox count={1} environment="labs" state={{ kind: "blocked", reason: "Wait" }} />);
    const button = screen.getByRole("button", { name: "Confirm 1 change on labs" });
    expect(within(button).getByText("labs").tagName).toBe("CODE");
  });

  it("calls onConfirm only from a click on the enabled button", () => {
    const onConfirm = vi.fn();
    render(<ConfirmBox count={2} environment="dev" state={{ kind: "enabled", onConfirm }} />);
    const button = screen.getByRole("button", { name: "Confirm 2 changes on dev" }) as HTMLButtonElement;
    expect(button.disabled).toBe(false);
    fireEvent.click(button);
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it("keeps the space before the environment in one label element", () => {
    render(<ConfirmBox count={0} environment="dev" state={{ kind: "blocked", reason: "Nothing to confirm" }} />);
    const button = screen.getByRole("button", { name: "Confirm 0 changes on dev" });
    // A flex button trims the end space of a text run before an element child. One label span keeps the space.
    expect(button.children).toHaveLength(1);
    expect(button.firstElementChild!.tagName).toBe("SPAN");
    expect(button.textContent).toBe("Confirm 0 changes on dev");
  });

  it("shows the blocked button in neutral colours, with the reason next to it", () => {
    render(<ConfirmBox count={0} environment="dev" state={{ kind: "blocked", reason: "Nothing to confirm" }} />);
    const button = screen.getByRole("button", { name: "Confirm 0 changes on dev" }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(button.getAttribute("aria-disabled")).toBe("true");
    expect(button.classList.contains("primary-button")).toBe(false);
    expect(button.classList.contains("confirm-button--blocked")).toBe(true);
    expect(screen.getByText("Nothing to confirm").parentElement).toBe(button.parentElement);
  });

  it("shows the enabled button with the accent class and no aria-disabled", () => {
    render(<ConfirmBox count={2} environment="dev" state={{ kind: "enabled", onConfirm: () => {} }} />);
    const button = screen.getByRole("button", { name: "Confirm 2 changes on dev" });
    expect(button.classList.contains("primary-button")).toBe(true);
    expect(button.hasAttribute("aria-disabled")).toBe(false);
  });

  it("shows no button when confirmed", () => {
    render(<ConfirmBox count={2} environment="dev" state={{ kind: "confirmed" }} />);
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByText("Confirmed")).toBeTruthy();
  });
});

describe("Banner", () => {
  it("shows the read only message", () => {
    render(<Banner kind="read-only" />);
    const banner = screen.getByRole("status");
    expect(banner.textContent).toContain("Changes cannot be applied on live. This environment is read only.");
  });

  it("uses an alert role for a stop", () => {
    render(<Banner kind="stop" message="Stopped at change 3. Nothing was rolled back." />);
    expect(screen.getByRole("alert").textContent).toContain("Stopped at change 3. Nothing was rolled back.");
  });
});
