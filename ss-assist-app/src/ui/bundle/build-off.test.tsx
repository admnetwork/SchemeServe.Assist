// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { ReviewedMapping } from "../../domain/bundle/mapping";
import { buildOffReason } from "../../jobs/import/words";
import { MappingReview } from "./MappingReview";

// Nic, 2026-12-04: "Build the proposal" was off because a batch file was not loaded, but the note under it talked only
// about mappings. The note now names the reason that the button is off. Synthetic data only.

afterEach(cleanup);

const open = (id: number): ReviewedMapping => ({ key: `insurer-${id}`, idKind: "insurer", sourceId: id, name: `Synth ${id}`, state: "unresolved", byName: "unresolved", candidates: [], held: true, problems: [], uses: [] });
const review = { mappings: [1, 2, 3, 4, 5, 6].map(open), counts: { matched: 0, choice: 0, create: 0, unresolved: 6, broken: 0 } };

// The note under the button, then the open items beside it.
const noteTexts = (button: HTMLElement) => (button.getAttribute("aria-describedby") ?? "").split(" ").map((id) => document.getElementById(id)?.textContent ?? "");

describe("the reason that Build the proposal is off", () => {
  it("names the batch files that are not loaded", () => {
    expect(buildOffReason({ notLoaded: ["rules-2.json"], onlyLoaded: false, existingMode: false, targetReady: false, targetReading: false })).toBe(
      '"Build the proposal" is off: 1 batch file is not loaded: rules-2.json. Load it, or choose "Import only these batches" above.',
    );
    expect(buildOffReason({ notLoaded: ["rules-2.json", "rules-3.json"], onlyLoaded: false, existingMode: false, targetReady: false, targetReading: false })).toBe(
      '"Build the proposal" is off: 2 batch files are not loaded: rules-2.json and rules-3.json. Load them, or choose "Import only these batches" above.',
    );
  });

  it("gives no reason for files that are not loaded when the person chose to import only the loaded batches", () => {
    expect(buildOffReason({ notLoaded: ["rules-2.json"], onlyLoaded: true, existingMode: false, targetReady: false, targetReading: false })).toBeUndefined();
  });

  it("asks for the target scheme in existing mode, and says when its read runs", () => {
    expect(buildOffReason({ notLoaded: [], onlyLoaded: false, existingMode: true, targetReady: false, targetReading: false })).toBe(
      '"Build the proposal" is off until you choose the target scheme above.',
    );
    expect(buildOffReason({ notLoaded: [], onlyLoaded: false, existingMode: true, targetReady: false, targetReading: true })).toBe(
      '"Build the proposal" is off while Assist reads the target scheme.',
    );
    expect(buildOffReason({ notLoaded: [], onlyLoaded: false, existingMode: true, targetReady: true, targetReading: false })).toBeUndefined();
  });

  it("gives both reasons when both apply", () => {
    const text = buildOffReason({ notLoaded: ["rules-2.json"], onlyLoaded: false, existingMode: true, targetReady: false, targetReading: false });
    expect(text).toContain("rules-2.json");
    expect(text).toContain("choose the target scheme");
  });

  it("shows the reason under the button in place of the mapping counts", () => {
    render(<MappingReview schemeName="Synth Home" sourceEnvironment="labs" environment="dev" review={review} insurers={[]} lookups={[]} onChoose={() => {}} buildOff='"Build the proposal" is off until you choose the target scheme above.' />);
    const button = screen.getByRole("button", { name: "Build the proposal" });
    expect(button.hasAttribute("disabled")).toBe(true);
    const [note, openText] = noteTexts(button);
    expect(note).toContain("is off until you choose the target scheme above.");
    expect(openText).toBe("6 insurers not resolved.");
  });

  it("keeps the mapping note alone when the button is on", () => {
    render(<MappingReview schemeName="Synth Home" sourceEnvironment="labs" environment="dev" review={review} insurers={[]} lookups={[]} onChoose={() => {}} onBuild={() => {}} />);
    const button = screen.getByRole("button", { name: "Build the proposal" });
    const [note] = noteTexts(button);
    expect(note).not.toContain("is off");
    expect(note).toContain("You can leave such units out.");
  });
});
