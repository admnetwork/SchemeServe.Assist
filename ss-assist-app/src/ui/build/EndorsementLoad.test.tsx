// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { leaveWork } from "../../../test/leave-work";
import { OFF_TEXT } from "../../jobs/off";
import { afterEach, describe, expect, it, vi } from "vitest";
import { expectSteadyMark } from "../../../test/drag";
import { viewFile } from "../../../test/file-viewer";
import { READ_TEXT, readEndorsementFile } from "../../domain/build/endorsements/file";
import { LOAD_TEXT, type LoadTarget } from "../../domain/build/endorsements/load";
import { endorsementLoadEntry, type EndorsementLoadRunView, type EndorsementLoadState } from "../../jobs/build/endorsement-load";
import { ENDORSEMENT_LOAD_TEXT, EndorsementLoad } from "./EndorsementLoad";
import { liveNote } from "../parts/ConfirmBox";

// The review of an endorsement load, slice 11 Task 3: the list, the marks, the wording, the edits, and the coverage
// line. No write. Synthetic data only.

const INSURER_A = 731_551;
const INSURER_B = 731_552;

const TARGET: LoadTarget = {
  library: [
    { identifier: "OLD01", insurerId: 0 },
    { identifier: "SYN01A", insurerId: INSURER_A },
    { identifier: "SYN01M", insurerId: INSURER_A },
  ],
  insurers: [
    { id: INSURER_A, name: "Synth Mutual" },
    { id: INSURER_B, name: "Example Re" },
  ],
};

function section(identifier: string, title: string, type: string, insurer: string, wording = "Wording.") {
  return [`## ${identifier}: ${title}`, "", `- Type: ${type}`, `- Insurer: ${insurer}`, "", wording, ""].join("\n");
}

const FILE = [
  "# Endorsements",
  "",
  "- Format: SchemeServe Assist endorsements",
  "- Version: 1",
  "",
  section("NEW01", "Flood exclusion", "Conditions", "Synth Mutual", "It is **agreed** that <u>flood</u> is excluded."),
  section("OLD01", "Old one", "Memorandum", "Any insurer"),
  section("DUP01", "First copy", "Conditions", "Synth Mutual"),
  section("DUP01", "Second copy", "Conditions", "Synth Mutual"),
  section("NEW05", "Theft cover", "Conditions", "Nobody Ltd"),
  section("BAD06", "Bad type", "Other", "Synth Mutual"),
  section("SYN07A", "Automatic", "Conditions", "Synth Mutual", "<table><tr><td>Cell</td></tr></table>"),
].join("\n");

function ready(text = FILE, target = TARGET): EndorsementLoadState {
  return { status: "ready", loadId: 1, fileName: "endorsements-labs-12.md", text, read: readEndorsementFile(text), target, sources: [] };
}

function show(state: EndorsementLoadState = ready(), onLoad = vi.fn()) {
  render(<EndorsementLoad schemeName="Synthetic shop" environment="dev" state={state} onLoad={onLoad} />);
  return onLoad;
}

function row(name: string) {
  return within(screen.getByRole("listitem", { name }));
}

function coverageText() {
  return screen.getByRole("status", { name: "Coverage" }).textContent;
}

afterEach(() => {
  cleanup();
});

describe("EndorsementLoad", () => {
  it("keeps the mark of the drop zone while the person drags over the elements in it", () => {
    show();
    expectSteadyMark(screen.getByRole("group", { name: "Endorsement file drop" }));
  });

  it("takes a dropped file, but not while Assist reads another one", () => {
    const file = new File([FILE], "synth.md");
    const drop = () => fireEvent.drop(screen.getByRole("group", { name: "Endorsement file drop" }), { dataTransfer: { files: [file] } });
    const onLoad = show({ status: "reading", fileName: "first.md" });
    drop();
    expect(onLoad).not.toHaveBeenCalled();
    cleanup();
    show({ status: "idle" }, onLoad);
    drop();
    expect(onLoad).toHaveBeenCalledExactlyOnceWith(file);
  });

  // Slice 19 Task 25.
  it("shows the file that the person loaded", async () => {
    show();
    expect(await viewFile("View endorsements-labs-12.md")).toEqual({ name: "endorsements-labs-12.md", text: FILE });
  });

  it("shows the identifier and the title side by side, then the type, the insurer, and the mark of each row", () => {
    show();
    const first = row("Section 1, NEW01");
    expect(first.getByText("NEW01")).toBeTruthy();
    expect(first.getByText("Flood exclusion")).toBeTruthy();
    expect(first.getByText("Conditions")).toBeTruthy();
    expect(first.getByText("Synth Mutual")).toBeTruthy();
    expect(first.getByText(ENDORSEMENT_LOAD_TEXT.marks.new)).toBeTruthy();
    expect(row("Section 2, OLD01").getByText(ENDORSEMENT_LOAD_TEXT.marks.exists)).toBeTruthy();
    expect(row("Section 2, OLD01").getByText("Any insurer")).toBeTruthy();
    expect(row("Section 3, DUP01").getByText(ENDORSEMENT_LOAD_TEXT.marks.duplicate)).toBeTruthy();
    expect(row("Section 4, DUP01").getByText(ENDORSEMENT_LOAD_TEXT.marks.duplicate)).toBeTruthy();
    expect(row("Section 5, NEW05").getByText(ENDORSEMENT_LOAD_TEXT.marks["unknown-insurer"])).toBeTruthy();
    expect(row("Section 6, BAD06").getByText(ENDORSEMENT_LOAD_TEXT.marks.unreadable)).toBeTruthy();
    expect(row("Section 6, BAD06").getByText(READ_TEXT.badType("Other"))).toBeTruthy();
  });

  it("gives a coverage line whose total equals the section count, and blocks while a row failed", () => {
    show();
    expect(coverageText()).toBe("7 sections: 2 to create, 1 not built, 4 failed.");
    expect(screen.getByText(ENDORSEMENT_LOAD_TEXT.blocked(4))).toBeTruthy();
  });

  it("shows the twin warning and the unusual HTML warning", () => {
    show();
    const auto = row("Section 7, SYN07A");
    expect(auto.getByText(LOAD_TEXT.noTwin("SYN07A", "SYN07M"))).toBeTruthy();
    expect(auto.getByText(LOAD_TEXT.unusualHtml(["the tag table", "the tag tr", "the tag td"]))).toBeTruthy();
  });

  it("opens the wording as it will be saved, with no HTML element from the file other than the allowed tags", () => {
    show();
    const first = row("Section 1, NEW01");
    fireEvent.click(first.getByRole("button", { name: "Open wording" }));
    const wording = first.getByRole("region", { name: "Wording of NEW01" });
    expect(wording.querySelector("strong")?.textContent).toBe("agreed");
    expect(wording.querySelector("u")).toBeNull();
    expect(wording.textContent).toContain("flood is excluded");
    // The exact HTML that the write saves, as text.
    expect(within(wording).getByText(/<strong>agreed<\/strong>/)).toBeTruthy();
  });

  it("maps an unknown insurer when the person chooses an insurer of the scheme", () => {
    show();
    const unknown = row("Section 5, NEW05");
    fireEvent.click(unknown.getByRole("button", { name: "Edit" }));
    const options = Array.from((unknown.getByLabelText("Insurer") as HTMLSelectElement).options).map((option) => option.text);
    expect(options).toEqual(["Choose an insurer", "Any insurer", "Synth Mutual", "Example Re"]);
    fireEvent.change(unknown.getByLabelText("Insurer"), { target: { value: String(INSURER_B) } });
    fireEvent.click(unknown.getByRole("button", { name: "Apply" }));
    expect(row("Section 5, NEW05").getByText(ENDORSEMENT_LOAD_TEXT.marks.new)).toBeTruthy();
    expect(row("Section 5, NEW05").getByText("Example Re")).toBeTruthy();
    expect(row("Section 5, NEW05").getByText(ENDORSEMENT_LOAD_TEXT.edited)).toBeTruthy();
    expect(coverageText()).toBe("7 sections: 3 to create, 1 not built, 3 failed.");
  });

  it("changes a title and a type, and shows the reason of an edit that cannot be saved", () => {
    show();
    const first = row("Section 1, NEW01");
    fireEvent.click(first.getByRole("button", { name: "Edit" }));
    fireEvent.change(first.getByLabelText("Title"), { target: { value: "Flood exclusion, revised" } });
    fireEvent.change(first.getByLabelText("Type"), { target: { value: "Memorandum" } });
    fireEvent.click(first.getByRole("button", { name: "Apply" }));
    const edited = row("Section 1, NEW01");
    expect(edited.getByText("Flood exclusion, revised")).toBeTruthy();
    expect(edited.getByText("Memorandum")).toBeTruthy();

    fireEvent.click(edited.getByRole("button", { name: "Edit" }));
    fireEvent.change(edited.getByLabelText("Title"), { target: { value: " " } });
    fireEvent.click(edited.getByRole("button", { name: "Apply" }));
    expect(row("Section 1, NEW01").getByText(ENDORSEMENT_LOAD_TEXT.marks.invalid)).toBeTruthy();
    expect(row("Section 1, NEW01").getByText(READ_TEXT.noTitle)).toBeTruthy();
  });

  it("leaves a row out only with a reason, which clears the duplicate, and puts it back", () => {
    show();
    const second = row("Section 4, DUP01");
    fireEvent.click(second.getByRole("button", { name: "Leave out" }));
    const confirm = second.getByRole("button", { name: "Leave out this row" });
    expect(confirm).toHaveProperty("disabled", true);
    fireEvent.change(second.getByLabelText("Reason to leave out"), { target: { value: "Second copy." } });
    fireEvent.click(second.getByRole("button", { name: "Leave out this row" }));
    expect(row("Section 4, DUP01").getByText(ENDORSEMENT_LOAD_TEXT.marks["left-out"])).toBeTruthy();
    expect(row("Section 4, DUP01").getByText(LOAD_TEXT.leftOut("Second copy."))).toBeTruthy();
    expect(row("Section 3, DUP01").getByText(ENDORSEMENT_LOAD_TEXT.marks.new)).toBeTruthy();
    expect(coverageText()).toBe("7 sections: 3 to create, 2 not built, 2 failed.");

    fireEvent.click(row("Section 4, DUP01").getByRole("button", { name: "Put back" }));
    expect(row("Section 4, DUP01").getByText(ENDORSEMENT_LOAD_TEXT.marks.duplicate)).toBeTruthy();
  });

  it("asks before the other form of a row drops typed text, and not for a form with none", () => {
    show();
    const first = row("Section 1, NEW01");
    const press = (name: string) => fireEvent.click(first.getByRole("button", { name }));
    const question = () => screen.queryByRole("alertdialog");
    press("Edit");
    press("Leave out");
    expect(question()).toBeNull();
    fireEvent.change(first.getByLabelText("Reason to leave out"), { target: { value: "Old." } });
    press("Leave out");
    expect(question()).toBeNull();
    press("Edit");
    expect(question()?.textContent).toContain("You have a reason that you did not use. Remove it?");
    fireEvent.click(screen.getByRole("button", { name: "Stay here" }));
    expect(first.getByLabelText<HTMLInputElement>("Reason to leave out").value).toBe("Old.");
    press("Edit");
    leaveWork();
    fireEvent.change(first.getByLabelText("Title"), { target: { value: "Flood exclusion, revised" } });
    press("Edit");
    expect(question()).toBeNull();
    press("Leave out");
    expect(question()?.textContent).toContain("You have an edit that you did not apply. Remove it?");
    fireEvent.click(screen.getByRole("button", { name: "Stay here" }));
    expect(first.getByLabelText<HTMLInputElement>("Title").value).toBe("Flood exclusion, revised");
    press("Leave out");
    leaveWork();
    expect(first.getByLabelText<HTMLInputElement>("Reason to leave out").value).toBe("");
  });

  it("offers only Leave out on an unreadable row", () => {
    show();
    const bad = row("Section 6, BAD06");
    expect(bad.queryByRole("button", { name: "Edit" })).toBeNull();
    expect(bad.getByRole("button", { name: "Leave out" })).toBeTruthy();
  });

  it("is ready when every failed row is fixed or left out", () => {
    const text = ["# Endorsements", "", section("NEW01", "One", "Conditions", "Synth Mutual"), section("BAD02", "Two", "Other", "Synth Mutual")].join("\n");
    show(ready(text));
    expect(screen.getByText(ENDORSEMENT_LOAD_TEXT.blocked(1))).toBeTruthy();
    const bad = row("Section 2, BAD02");
    fireEvent.click(bad.getByRole("button", { name: "Leave out" }));
    fireEvent.change(bad.getByLabelText("Reason to leave out"), { target: { value: "Fix later." } });
    fireEvent.click(bad.getByRole("button", { name: "Leave out this row" }));
    expect(screen.getByText(ENDORSEMENT_LOAD_TEXT.ready(1))).toBeTruthy();
  });

  it("shows the problems of the file header", () => {
    show(ready(FILE.replace("- Version: 1", "- Version: 2")));
    expect(screen.getByText(READ_TEXT.version("2"))).toBeTruthy();
  });

  it("passes a chosen file to onLoad, and shows a failed read", () => {
    const onLoad = show({ status: "failed", reason: "Assist could not read the endorsements of scheme 12." });
    expect(screen.getByText("Assist could not read the endorsements of scheme 12.")).toBeTruthy();
    const file = new File(["# Endorsements"], "endorsements.md", { type: "text/markdown" });
    fireEvent.change(screen.getByLabelText("Endorsement file"), { target: { files: [file] } });
    expect(onLoad).toHaveBeenCalledWith(file);
  });
});

describe("EndorsementLoad Confirm (Task 4)", () => {
  const CLEAN = ["# Endorsements", "", "- Format: SchemeServe Assist endorsements", "- Version: 1", "", section("NEW01", "Flood exclusion", "Conditions", "Synth Mutual"), section("NEW02", "Theft cover", "Memorandum", "Any insurer")].join("\n");

  function showRun(state: EndorsementLoadState, run: Partial<EndorsementLoadRunView> = {}) {
    const onConfirm = vi.fn();
    render(<EndorsementLoad schemeName="Synthetic shop" environment="dev" state={state} onLoad={vi.fn()} run={{ state: { status: "idle" }, off: false, onConfirm, ...run }} />);
    return onConfirm;
  }

  it.each([
    ["Edit", "Title"],
    ["Leave out", "Reason to leave out"],
  ])("keeps the Confirm off, with the reason, while the form of %s has typed text that is not applied", (open, field) => {
    const onConfirm = showRun(ready(CLEAN));
    const confirm = () => screen.getByRole<HTMLButtonElement>("button", { name: /^Confirm: create/ });
    const first = row("Section 1, NEW01");
    fireEvent.click(first.getByRole("button", { name: open }));
    expect(confirm().disabled).toBe(false);
    fireEvent.change(first.getByLabelText(field), { target: { value: "Typed and not applied" } });
    expect(confirm().disabled).toBe(true);
    const words = (confirm().getAttribute("aria-describedby") ?? "").split(" ").map((id) => document.getElementById(id)?.textContent);
    expect(words.join(" ")).toContain(OFF_TEXT.endorsementTyped);
    fireEvent.click(confirm());
    expect(onConfirm).not.toHaveBeenCalled();
    fireEvent.click(first.getByRole("button", { name: "Cancel" }));
    expect(confirm().disabled).toBe(false);
  });

  it("keeps the Confirm off while a row failed", () => {
    const onConfirm = showRun(ready());
    const confirm = screen.getByRole("button", { name: /^Confirm: create/ });
    expect((confirm as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(confirm);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("shows one step with each identifier and title, and gives the review to onConfirm", () => {
    const onConfirm = showRun(ready(CLEAN));
    const step = within(screen.getByRole("region", { name: "Step 1: Create 2 endorsements" }));
    expect(step.getByText("NEW01")).toBeTruthy();
    expect(step.getByText("Flood exclusion")).toBeTruthy();
    expect(step.getByText("NEW02")).toBeTruthy();
    expect(step.getByText("Theft cover")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Confirm: create 2 endorsements on dev" }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onConfirm.mock.calls[0][0].toCreate.map(({ identifier }: { identifier: string }) => identifier)).toEqual(["NEW01", "NEW02"]);
  });

  it("shows no live text with the Confirm on dev", () => {
    showRun(ready(CLEAN));
    expect(screen.queryByText(liveNote("live") as string)).toBeNull();
  });

  it("keeps the Confirm off while the action is off", () => {
    showRun(ready(CLEAN), { off: true });
    expect((screen.getByRole("button", { name: "Confirm: create 2 endorsements on dev" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("after an unexpected error, keeps the rows locked, hides the Confirm, and shows the reason", () => {
    showRun(ready(CLEAN), { state: { status: "error", reason: "Assist stopped because of an unexpected error." } });
    expect(screen.queryByRole("button", { name: /^Confirm: create/ })).toBeNull();
    expect(row("Section 1, NEW01").queryByRole("button", { name: "Edit" })).toBeNull();
    expect(row("Section 1, NEW01").queryByRole("button", { name: "Leave out" })).toBeNull();
    expect(screen.getByRole("alert").textContent).toBe("Assist stopped because of an unexpected error.");
  });

  it("shows the failure and each endorsement not yet sent", () => {
    showRun(ready(CLEAN), {
      state: {
        status: "finished",
        state: "failed",
        message: "Step message.",
        report: {
          created: [{ identifier: "NEW01", title: "Flood exclusion", insurerId: INSURER_A, id: 880_001 }],
          failure: { identifier: "NEW02", reason: "SchemeServe refused it: Title: too long." },
          notSent: [{ identifier: "NEW03", title: "Fire cover", insurerId: 0 }],
          readBack: [],
          others: [],
        },
      },
    });
    const result = within(screen.getByRole("region", { name: "Result of the load" }));
    expect(result.getByText(ENDORSEMENT_LOAD_TEXT.created("NEW01", 880_001))).toBeTruthy();
    expect(result.getByText(ENDORSEMENT_LOAD_TEXT.failed("NEW02", "SchemeServe refused it: Title: too long."))).toBeTruthy();
    expect(within(result.getByRole("list", { name: "Not sent" })).getByText("NEW03")).toBeTruthy();
  });
});

describe("endorsementLoadEntry", () => {
  it("hides the action on a read-only session, and with no scheme open", () => {
    expect(endorsementLoadEntry({ readOnly: true, schemeOpen: true, busy: false })).toBe("hidden");
    expect(endorsementLoadEntry({ readOnly: false, schemeOpen: false, busy: false })).toBe("hidden");
  });

  it("turns the action off while another run is in progress", () => {
    expect(endorsementLoadEntry({ readOnly: false, schemeOpen: true, busy: true })).toBe("off");
  });

  it("offers the action on a session that can write", () => {
    expect(endorsementLoadEntry({ readOnly: false, schemeOpen: true, busy: false })).toBe("on");
  });
});
