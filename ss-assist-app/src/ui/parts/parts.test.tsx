// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { ReactElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Source } from "../../domain/proposal";
import { Banner } from "./Banner";
import { ConfirmBox, emailWarning, TYPED_REPLY_NOTE, type PublishInBox } from "./ConfirmBox";
import { DebugProvider } from "../debug";
import { ReadOnlyProvider } from "../read-only";
import { IssueRow } from "./IssueRow";
import { formatDuration, MethodBadge } from "./MethodBadge";
import { SchemeSourceRow } from "./SchemeSourceRow";
import { NotReadCard, SourceRow } from "./SourceRow";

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

  // Slice 13 Task 2: the label belongs to the session, not to the environment.
  it.each([
    ["source", () => <SourceRow source={{ ...userSource, environment: "live" }} />],
    ["scheme", () => <SchemeSourceRow name="Synthetic cargo" schemeId={55} reads={[{ ...userSource, environment: "live" }]} />],
  ])("marks a %s row from live as read only in a read-only session only", (_name, row) => {
    render(<ReadOnlyProvider readOnly>{row()}</ReadOnlyProvider>);
    expect(screen.getAllByText("Read only").length).toBeGreaterThan(0);
    expect(screen.getAllByText("LIVE, read only").length).toBeGreaterThan(0);
    cleanup();
    render(<ReadOnlyProvider readOnly={false}>{row()}</ReadOnlyProvider>);
    expect(screen.queryByText(/read only/i)).toBeNull();
    expect(screen.getAllByText("LIVE").length).toBeGreaterThan(0);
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

  it("shows the not read card", () => {
    render(<NotReadCard lines={["Rules: 212 rules not read."]} />);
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
    render(<IssueRow issue={{ id: "validate:live-steps", title: "This session is read-only", reason: "A proposal in a read-only session must have no steps.", blocking: true }} />);
    expect(screen.getByText("Blocks sign-off")).toBeTruthy();
    expect(screen.getByText("This session is read-only")).toBeTruthy();
    expect(screen.getByText("A proposal in a read-only session must have no steps.")).toBeTruthy();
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

// Artboard C05, for a status change and a quote. Core does not read sendAllEmailsTo, so the platform sends emails to
// the scheme's own recipients (R11, spec slice 5 A8). Slice 5 plan Task 13.
describe("ConfirmBox email warning", () => {
  const warning = (environment: string) =>
    `On ${environment} the emails that the platform sends are real: they go to the scheme's own recipients, not to a test inbox.`;

  it.each(["labs", "beta", "live"] as const)("gives the full warning on %s, in words that fit a status change and a quote", (environment) => {
    expect(emailWarning(environment)).toBe(warning(environment));
  });

  it("gives no warning on dev", () => {
    expect(emailWarning("dev")).toBeNull();
  });

  it.each(["labs", "beta", "live"] as const)("shows the warning on %s after the text, in the same sentence run", (environment) => {
    render(<ConfirmBox count={1} environment={environment} state={{ kind: "blocked", reason: "Wait" }} text="Writes 1 change." emails />);
    expect(screen.getByText(/^Writes 1 change\./).textContent).toBe(`Writes 1 change. ${warning(environment)}`);
  });

  it("shows the warning with no text", () => {
    render(<ConfirmBox count={1} environment="beta" state={{ kind: "blocked", reason: "Wait" }} emails />);
    expect(screen.getByText(warning("beta"))).toBeTruthy();
  });

  it("shows no warning on dev", () => {
    render(<ConfirmBox count={1} environment="dev" state={{ kind: "blocked", reason: "Wait" }} text="Writes 1 change." emails />);
    expect(screen.queryByText(/emails that the platform sends are real/)).toBeNull();
    expect(screen.getByText(/^Writes 1 change\./).textContent).toBe("Writes 1 change.");
  });

  it("shows no warning when the write sends no emails", () => {
    render(<ConfirmBox count={1} environment="labs" state={{ kind: "blocked", reason: "Wait" }} text="Writes 1 change." />);
    expect(screen.queryByText(/emails that the platform sends are real/)).toBeNull();
  });

  it("names no recipient", () => {
    for (const environment of ["labs", "beta", "live"] as const) {
      const text = emailWarning(environment)!;
      expect(text).not.toMatch(/@/);
      expect(text).not.toMatch(/\b(broker|client|agent|insurer|underwriter|customer)s?\b/i);
    }
  });
});

// Slice 13 Task 1: a write on live affects real customers, so the box says it for each kind of write.
describe("ConfirmBox on live", () => {
  const LIVE_NOTE = "This is live. The change affects real customers.";

  it("shows the live text and names live on the enabled button", () => {
    const onConfirm = vi.fn();
    render(<ConfirmBox count={1} environment="live" state={{ kind: "enabled", onConfirm }} />);
    expect(screen.getByText(LIVE_NOTE)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Confirm 1 change on live" }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it("shows the live text and the email warning for a write that sends emails", () => {
    render(<ConfirmBox count={1} environment="live" state={{ kind: "blocked", reason: "Wait" }} text="Writes 1 change." emails />);
    expect(screen.getByText(LIVE_NOTE)).toBeTruthy();
    expect(screen.getByText(/^Writes 1 change\./).textContent).toBe(`Writes 1 change. ${emailWarning("live")}`);
  });

  it("shows the live text and no email warning for a save", () => {
    render(<ConfirmBox count={1} unit="step" environment="live" state={{ kind: "blocked", reason: "Wait" }} save="Saves 1 change." />);
    expect(screen.getByText(LIVE_NOTE)).toBeTruthy();
    expect(screen.queryByText(/emails that the platform sends are real/)).toBeNull();
  });

  it("describes each button with the live text of its own box, enabled or blocked", () => {
    render(
      <>
        <ConfirmBox count={1} environment="live" state={{ kind: "enabled", onConfirm: () => {} }} />
        <ConfirmBox count={2} environment="live" state={{ kind: "blocked", reason: "Wait" }} />
      </>,
    );
    const notes = screen.getAllByText(LIVE_NOTE);
    const ids = ["Confirm 1 change on live", "Confirm 2 changes on live"].map((name) => screen.getByRole("button", { name }).getAttribute("aria-describedby"));
    expect(ids.map((id) => document.getElementById(id ?? ""))).toEqual(notes);
    expect(new Set(ids).size).toBe(2);
  });

  it("gives the button no description on dev", () => {
    render(<ConfirmBox count={1} environment="dev" state={{ kind: "enabled", onConfirm: () => {} }} />);
    expect(screen.getByRole("button", { name: "Confirm 1 change on dev" }).hasAttribute("aria-describedby")).toBe(false);
  });

  it("keeps the live text after Confirm", () => {
    render(<ConfirmBox count={1} environment="live" state={{ kind: "confirmed" }} />);
    expect(screen.getByText(LIVE_NOTE)).toBeTruthy();
    expect(screen.getByText("Confirmed")).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it.each(["dev", "labs", "beta"] as const)("shows no live text on %s", (environment) => {
    render(<ConfirmBox count={1} environment={environment} state={{ kind: "blocked", reason: "Wait" }} text="Writes 1 change." emails />);
    expect(screen.queryByText(/real customers/)).toBeNull();
  });
});

// Design A02: for scheme work, the box holds "Step 1 of 2: save" with the button, then "Step 2 of 2: publish".
// One Confirm runs both. Step 2 has its own choice to include or leave out. Plan Task 10.
describe("ConfirmBox with Save and Publish", () => {
  const SAVE = "Saves 1 change to the saved question set on dev. New quotes do not use the saved set until it is published.";
  const PUBLISH = "Publish puts the saved set in use for new quotes on dev.";

  function publish(overrides: Partial<PublishInBox> = {}): PublishInBox {
    return {
      text: PUBLISH,
      included: true,
      locked: false,
      onInclude: () => {},
      state: { label: "Included", kind: "included" },
      ...overrides,
    };
  }

  function stepTwo() {
    return within(screen.getByRole("group", { name: "Step 2: Publish the saved set" }));
  }

  it("shows step 1 with the Confirm button, then step 2 with its include control, in one box", () => {
    const onConfirm = vi.fn();
    const { container } = render(
      <ConfirmBox count={2} unit="step" environment="dev" state={{ kind: "enabled", onConfirm }} save={SAVE} publish={publish()} />,
    );
    const box = container.querySelector(".confirm-box");
    expect(screen.getByText("Step 1 of 2: save")).toBeTruthy();
    expect(screen.getByText(SAVE)).toBeTruthy();
    const button = screen.getByRole("button", { name: "Confirm 2 steps on dev" });
    expect(box?.contains(button)).toBe(true);
    expect(stepTwo().getByText("Step 2 of 2: publish")).toBeTruthy();
    expect(stepTwo().getByText(PUBLISH)).toBeTruthy();
    expect(stepTwo().getByText("Included")).toBeTruthy();
    const include = stepTwo().getByRole("checkbox", { name: "Include step 2" }) as HTMLInputElement;
    expect(include.checked).toBe(true);
    expect(box?.contains(include)).toBe(true);
    // Step 2 comes after the button and the note, as in A02.
    expect(button.compareDocumentPosition(include) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // Publish has no button of its own. One Confirm runs both steps.
    expect(screen.getAllByRole("button")).toHaveLength(1);
    fireEvent.click(button);
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it("names each other step in the order of the run", () => {
    render(<ConfirmBox count={4} unit="step" environment="dev" state={{ kind: "enabled", onConfirm: () => {} }} save={SAVE} publish={publish({ n: 3, of: 4 })} others={[{ n: 2, name: "Change the rules" }, { n: 4, name: "Move the notes" }]} />);
    expect(screen.getAllByText(/^Step \d of 4: /).map(({ textContent }) => textContent)).toEqual(["Step 1 of 4: save", "Step 2 of 4: change the rules", "Step 3 of 4: publish", "Step 4 of 4: move the notes"]);
  });

  it("gives the include choice to onInclude", () => {
    const onInclude = vi.fn();
    render(<ConfirmBox count={2} unit="step" environment="dev" state={{ kind: "enabled", onConfirm: () => {} }} save={SAVE} publish={publish({ onInclude })} />);
    fireEvent.click(stepTwo().getByRole("checkbox", { name: "Include step 2" }));
    expect(onInclude).toHaveBeenCalledWith(false);
  });

  it("shows a left-out step 2 with its state", () => {
    render(
      <ConfirmBox
        count={1}
        unit="step"
        environment="dev"
        state={{ kind: "enabled", onConfirm: () => {} }}
        save={SAVE}
        publish={publish({ included: false, state: { label: "Left out", kind: "left-out" } })}
      />,
    );
    expect((stepTwo().getByRole("checkbox", { name: "Include step 2" }) as HTMLInputElement).checked).toBe(false);
    expect(stepTwo().getByText("Left out")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Confirm 1 step on dev" })).toBeTruthy();
  });

  it("keeps both steps after Confirm, with the include control locked and the result of step 2", () => {
    render(
      <ConfirmBox
        count={2}
        unit="step"
        environment="dev"
        state={{ kind: "confirmed" }}
        save={SAVE}
        publish={publish({ locked: true, state: { label: "Outcome unknown", kind: "outcome-unknown" } })}
      />,
    );
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByText("Confirmed")).toBeTruthy();
    expect(screen.getByText("Step 1 of 2: save")).toBeTruthy();
    expect((stepTwo().getByRole("checkbox", { name: "Include step 2" }) as HTMLInputElement).disabled).toBe(true);
    expect(stepTwo().getByText("Outcome unknown")).toBeTruthy();
  });

  it("shows the reason of a blocked Confirm next to the button", () => {
    render(<ConfirmBox count={2} unit="step" environment="dev" state={{ kind: "blocked", reason: "Wait" }} save={SAVE} publish={publish()} />);
    const button = screen.getByRole("button", { name: "Confirm 2 steps on dev" });
    expect(screen.getByText("Wait").parentElement).toBe(button.parentElement);
  });
});

describe("Banner", () => {
  it("shows the read only message", () => {
    render(<Banner kind="read-only" />);
    const banner = screen.getByRole("status");
    expect(banner.textContent).toContain("Local dev does not write to live, so Assist cannot apply a change here.");
  });

  it("uses an alert role for a stop", () => {
    render(<Banner kind="stop" message="Stopped at change 3. Nothing was rolled back." />);
    expect(screen.getByRole("alert").textContent).toContain("Stopped at change 3. Nothing was rolled back.");
  });
});
