// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { keyOf, MANIFEST, MAPPINGS, RECORDS, RESOLVING, TARGET } from "../../../test/import-plan";
import { addEntry, emptyImportMap, type ImportMap } from "../../domain/bundle/import-map";
import { encodeBatchFile } from "../../domain/bundle/manifest";
import { reviewMappings, type Mapping, type MappingChoice, type MappingTarget, type TargetItem } from "../../domain/bundle/mapping";
import { unitKeyText } from "../../domain/bundle/types";
import { ImportPanel } from "./ImportPanel";
import { MappingReview } from "./MappingReview";
import { SearchPicker } from "./SearchPicker";

// The import entry, the summary, and the mapping review, matched to artboards E07 to E11 (slice 19 Task 8).
// Synthetic data only.

afterEach(cleanup);

const insurers: TargetItem[] = [{ id: 1050, name: "Synth Mutual" }, ...Array.from({ length: 20 }, (_, index) => ({ id: 2000 + index, name: `Made-up insurer ${index + 1}` }))];
const target: MappingTarget = { environment: "dev", insurers, lookups: [], lookupColumns: new Map(), types: undefined };
const record = (sourceId: number, name: string) => ({ sourceId, name, prefix: "SYN", policyRefPrefix: "SYNP", fullname: `${name} Limited`, regulator: null, tradeDeclaration: null });
const base = { candidates: [], held: true, uses: [] };
const NEAR: Mapping = { ...base, key: "near", idKind: "insurer", sourceId: 50, name: "synth mutual", state: "choice", candidates: [insurers[0]], insurer: record(50, "synth mutual"), reason: "A name differs only in case or spaces." };
const NONE: Mapping = { ...base, key: "none", idKind: "insurer", sourceId: 51, name: "Synth Re", state: "unresolved", insurer: record(51, "Synth Re"), reason: "No insurer with this name on dev." };
const TYPES: Mapping[] = [1, 2, 3].map((id) => ({ ...base, key: `type-${id}`, idKind: "condition-type", sourceId: id, name: `Made-up type ${id}`, state: "matched", target: { id, name: `Made-up type ${id}` } }));

function Review({ mappings, onBuild = () => {}, onChose }: { mappings: Mapping[]; onBuild?: () => void; onChose?: (choice: MappingChoice | undefined) => void }) {
  const [choices, setChoices] = useState<ReadonlyMap<string, MappingChoice>>(new Map());
  return (
    <MappingReview
      schemeName="Synth Home"
      sourceEnvironment="labs"
      environment="dev"
      review={reviewMappings(mappings, choices, target)}
      insurers={insurers}
      lookups={[]}
      onBuild={onBuild}
      onChoose={(key, choice) => {
        onChose?.(choice);
        setChoices((current) => {
          const next = new Map(current);
          if (choice) next.set(key, choice);
          else next.delete(key);
          return next;
        });
      }}
    />
  );
}
const row = (name: string) => within(screen.getByRole("listitem", { name }));

describe("A row of the mapping review", () => {
  it("I1: shows a matched item in one line, with its choices behind Change", () => {
    render(<Review mappings={[{ ...NEAR, state: "matched", target: insurers[0], candidates: [] }]} />);
    const item = row("Insurer synth mutual");
    expect(item.getByText("Matched")).toBeTruthy();
    expect(item.getByText("1050")).toBeTruthy();
    expect(item.queryByRole("radiogroup")).toBeNull();
    const change = item.getByRole("button", { name: "Change Insurer synth mutual" });
    expect(change.getAttribute("aria-expanded")).toBe("false");
    change.focus();
    fireEvent.click(change);
    expect(change.getAttribute("aria-expanded")).toBe("true");
    expect(document.activeElement).toBe(change);
    expect(item.getByRole("radiogroup")).toBeTruthy();
  });

  it("I3: has the choices of an open item as radio buttons, with the suggested item first", () => {
    render(<Review mappings={[NEAR]} />);
    const group = within(row("Insurer synth mutual").getByRole("radiogroup"));
    const radios = group.getAllByRole("radio");
    expect(radios.map((radio) => radio.getAttribute("aria-label"))).toEqual(["Use Synth Mutual (dev 1050)", "Create from the source record", "Pick another insurer"]);
    fireEvent.click(radios[0]);
    expect(row("Insurer synth mutual").getByText("Matched")).toBeTruthy();
    expect((row("Insurer synth mutual").getAllByRole("radio")[0] as HTMLInputElement).checked).toBe(true);
  });

  it("gives the focus to the choices after Undo", () => {
    render(<Review mappings={[NEAR]} />);
    fireEvent.click(row("Insurer synth mutual").getAllByRole("radio")[0]);
    fireEvent.click(row("Insurer synth mutual").getByRole("button", { name: "Undo" }));
    expect(row("Insurer synth mutual").getByText("Needs a choice")).toBeTruthy();
    expect(document.activeElement).toBe(row("Insurer synth mutual").getAllByRole("radio")[0]);
  });

  it("I12: gives one line for the types that need nothing, and opens to each one", () => {
    render(<Review mappings={TYPES} />);
    expect(screen.queryByRole("listitem", { name: "Condition type Made-up type 1" })).toBeNull();
    const fold = screen.getByRole("button", { name: /^Show 3 condition types/ });
    fireEvent.click(fold);
    expect(screen.getByRole("listitem", { name: "Condition type Made-up type 1" })).toBeTruthy();
  });

  it("I15: folds the fields of a new insurer behind Edit fields, and keeps them open for a problem", () => {
    render(<Review mappings={[NONE]} />);
    fireEvent.click(row("Insurer Synth Re").getByRole("radio", { name: "Create from the source record" }));
    fireEvent.change(row("Insurer Synth Re").getByLabelText("Name"), { target: { value: "Synth & Re" } });
    expect(row("Insurer Synth Re").queryByRole("button", { name: /fields/ })).toBeNull();
    fireEvent.change(row("Insurer Synth Re").getByLabelText("Name"), { target: { value: "Synth and Re" } });
    const button = row("Insurer Synth Re").getByRole("button", { name: "Hide the fields" });
    button.focus();
    fireEvent.click(button);
    expect(row("Insurer Synth Re").queryByLabelText("Name")?.closest("[hidden]")).toBeTruthy();
    expect(document.activeElement).toBe(row("Insurer Synth Re").getByRole("button", { name: "Edit fields" }));
  });
});

describe("The counts of the mapping review (I4, P1)", () => {
  it("go to the next open item, and then to the one after it", () => {
    const second = { ...NEAR, key: "near-2", sourceId: 52, name: "SYNTH MUTUAL" };
    render(<Review mappings={[NEAR, second, ...TYPES]} />);
    const count = screen.getByRole("button", { name: "2 need a choice" });
    fireEvent.click(count);
    expect(document.activeElement).toBe(screen.getByRole("listitem", { name: "Insurer synth mutual" }));
    fireEvent.click(count);
    expect(document.activeElement).toBe(screen.getByRole("listitem", { name: "Insurer SYNTH MUTUAL" }));
  });

  it("open the line that holds the item", () => {
    render(<Review mappings={TYPES} />);
    fireEvent.click(screen.getByRole("button", { name: "3 matched" }));
    expect(document.activeElement).toBe(screen.getByRole("listitem", { name: "Condition type Made-up type 1" }));
  });

  it("I18: show the open items beside Build the proposal, which stays on", () => {
    render(<Review mappings={[NEAR, NONE]} />);
    expect(screen.getByRole("button", { name: "Build the proposal" }).hasAttribute("disabled")).toBe(false);
    expect(screen.getByText("1 insurer not resolved, and 1 choice open.")).toBeTruthy();
  });
});

describe("The search of a long list (P4)", () => {
  const items = insurers.map(({ id, name }) => ({ value: String(id), label: `${name} (${id})` }));

  it("shows the items that match, and always the picked one", () => {
    const pick = vi.fn();
    render(<SearchPicker label="Insurer" name="insurer" items={items} value="1050" placeholder="Pick an insurer" onPick={pick} />);
    fireEvent.change(screen.getByRole("searchbox", { name: "Search: Insurer" }), { target: { value: "INSURER 20" } });
    expect(screen.getAllByRole("option").map((option) => (option as HTMLOptionElement).value)).toEqual(["", "1050", "2019"]);
    fireEvent.change(screen.getByRole("combobox", { name: "Insurer" }), { target: { value: "2019" } });
    expect(pick).toHaveBeenCalledWith("2019");
  });

  it("is not there for a short list", () => {
    render(<SearchPicker label="Insurer" name="insurer" items={items.slice(0, 10)} value="" placeholder="Pick an insurer" onPick={() => {}} />);
    expect(screen.queryByRole("searchbox")).toBeNull();
    expect(screen.getAllByRole("option")).toHaveLength(11);
  });

  it("says that a very long list is cut, and how to find the rest", () => {
    const long = Array.from({ length: 400 }, (_, index) => ({ value: String(index + 1), label: `Made-up ${index + 1}` }));
    render(<SearchPicker label="Lookup" name="lookup" items={long} value="" placeholder="Pick a lookup" onPick={() => {}} />);
    expect(screen.getAllByRole("option")).toHaveLength(101);
    expect(screen.getByText("The list shows 100 of 400. Type more of the name.")).toBeTruthy();
  });
});

const FILES = (() => {
  const batchOf = new Map(MANIFEST.units.map((unit) => [unitKeyText(unit), unit.batch]));
  return new Map(MANIFEST.batches.map(({ file }) => [file, encodeBatchFile(MANIFEST.bundleId, file, RECORDS.filter(({ unit }) => batchOf.get(unitKeyText(unit)) === file))]));
})();
const CHECKED = { status: "checked" as const, files: FILES, check: { problems: [], manifest: MANIFEST }, format: undefined, readAt: "2026-12-30T10:00:00Z" };
const EMPTY = { status: "empty" as const };

function Page({ state = CHECKED, mapped = true, choices = RESOLVING, map }: { state?: unknown; mapped?: boolean; choices?: [string, MappingChoice][]; map?: ImportMap }) {
  const ready = state === CHECKED && mapped;
  const [chosen] = useState(() => new Map(choices));
  const [ownReview] = useState(() => reviewMappings(MAPPINGS, chosen, TARGET));
  const [mapping] = useState(() => ({ status: "ready" as const, mappings: MAPPINGS, target: TARGET, sources: [], notRead: [] }));
  const runner = { state: { status: "idle" }, map, saved: true, missing: [], show: () => {}, readLater: async () => {}, start: async () => undefined, recreate: async () => undefined, download: () => {}, downloadResult: () => {}, forget: () => {} };
  return (
    <ImportPanel
      environment="dev"
      readOnly={false}
      state={state as never}
      onLoad={() => {}}
      onLoadMap={() => {}}
      mapping={ready ? mapping : { status: "idle" }}
      review={ready ? ownReview : undefined}
      onMap={() => {}}
      onChoose={() => {}}
      choices={chosen}
      accountId={4471}
      settingsReadable
      runner={runner as never}
      onClose={() => {}}
    />
  );
}
// A choice for each open item of the bundle.
const ALL_RESOLVED: [string, MappingChoice][] = [...RESOLVING, [keyOf("insurer", 12), { kind: "use", target: TARGET.insurers[0] }]];
const bundleTitle = `Bundle of ${MANIFEST.source.schemeName}`;
const reviewTitle = `Mapping review: ${MANIFEST.source.schemeName} to dev`;

describe("The steps of the import page (I2)", () => {
  it("fold the bundle to one line when the mapping review shows, and open it again", () => {
    const view = render(<Page mapped={false} />);
    expect(screen.getByRole("button", { name: "Map to dev" })).toBeTruthy();
    screen.getByRole("button", { name: "Map to dev" }).focus();
    fireEvent.click(screen.getByRole("button", { name: "Map to dev" }));
    view.rerender(<Page />);
    expect(screen.queryByRole("button", { name: "Map to dev" })).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: reviewTitle }));
    const card = within(screen.getByRole("region", { name: bundleTitle }));
    expect(card.getByText(new RegExp(`^From \\w+: ${MANIFEST.units.length} units in`))).toBeTruthy();
    const show = card.getByRole("button", { name: `Show ${bundleTitle}` });
    show.focus();
    fireEvent.click(show);
    expect(screen.getByRole("button", { name: "Map to dev" })).toBeTruthy();
    expect(document.activeElement).toBe(card.getByRole("button", { name: `Hide ${bundleTitle}` }));
  });

  it("fold the mapping review after Build the proposal, and give the focus to the proposal", () => {
    render(<Page choices={ALL_RESOLVED} />);
    fireEvent.click(screen.getByRole("button", { name: "Build the proposal" }));
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: /^Import proposal:/ }));
    expect(screen.queryByRole("button", { name: "Build the proposal" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: `Show ${reviewTitle}` }));
    expect(screen.getByRole("button", { name: "Build the proposal" })).toBeTruthy();
  });

  it("keep the mapping review open when an item is open, and name the count in red in its folded line", () => {
    render(<Page choices={[]} />);
    fireEvent.click(screen.getByRole("button", { name: "Build the proposal" }));
    expect(screen.getByRole("button", { name: "Build the proposal" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: `Hide ${reviewTitle}` }));
    const line = within(screen.getByRole("region", { name: reviewTitle })).getAllByText(/not resolved/).find((item) => !item.closest("[hidden]"))!;
    expect(line.className).toContain("export-problem");
  });

  it("fold the drop zone when a whole bundle is loaded, and still take a file", () => {
    render(<Page />);
    expect(screen.queryByRole("button", { name: "Choose a file" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Show Load another bundle, or an import map" }));
    expect(screen.getByRole("button", { name: "Choose a file" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Load an import map" }).hasAttribute("disabled")).toBe(false);
  });
});

describe("The entry of the import (I13, P18, P21)", () => {
  it("shows no card of an import map before a map exists, and both buttons side by side", () => {
    render(<Page state={EMPTY} />);
    expect(screen.queryByRole("region", { name: /^Import map/ })).toBeNull();
    const drop = within(screen.getByRole("group", { name: "Bundle drop" }));
    expect(drop.getByRole("button", { name: "Choose a file" })).toBeTruthy();
    const map = drop.getByRole("button", { name: "Load an import map" });
    expect(map.hasAttribute("disabled")).toBe(true);
    expect(document.getElementById(map.getAttribute("aria-describedby") ?? "")?.textContent).toMatch(/Load its bundle first/);
  });

  it("names a zip of rating files, and says where to upload them", () => {
    render(<Page state={{ status: "refused", refusal: "rating-files" }} />);
    const text = screen.getByRole("alert").textContent;
    expect(text).toContain("rating files");
    expect(text).toContain("admin site");
  });

  it("says which import made the map, which scheme it created, and that a reload keeps it", () => {
    const map = addEntry(emptyImportMap(MANIFEST.bundleId, "dev"), { key: "s", idKind: "scheme", sourceId: 5, name: "Synth Home", targetId: 90001, how: "created" });
    render(<Page map={map} />);
    const card = within(screen.getByRole("region", { name: "Import map" }));
    expect(card.getByText(`An import of bundle ${MANIFEST.bundleId} on dev made this map. It created scheme Synth Home (id 90001).`)).toBeTruthy();
    expect(card.getByText("The map stays in this browser. A reload of the page does not clear it.")).toBeTruthy();
  });

  it("I16: shows the counts as chips", () => {
    render(<Page mapped={false} />);
    const chips = within(screen.getByRole("list", { name: "Counts" })).getAllByRole("listitem");
    expect(chips.at(-1)?.textContent).toBe(`${MANIFEST.units.length} units in all`);
  });
});
