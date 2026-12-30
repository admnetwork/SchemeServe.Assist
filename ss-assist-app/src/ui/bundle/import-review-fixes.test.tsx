// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { builtBundle } from "../../../test/built-bundle";
import { keyOf, MANIFEST, MAPPINGS, RECORDS, RESOLVING, TARGET } from "../../../test/import-plan";
import { openRow, targetIdOf } from "../../../test/review-rows";
import type { ImportEdits } from "../../domain/bundle/import-plan";
import { encodeBatchFile } from "../../domain/bundle/manifest";
import { buildMappings, reviewMappings, type Mapping, type MappingChoice, type MappingTarget, type TargetItem } from "../../domain/bundle/mapping";
import type { RuleMatchRow } from "../../domain/bundle/rule-match";
import { unitKeyText, type BundleRecord, type Manifest } from "../../domain/bundle/types";
import { ImportPanel } from "./ImportPanel";
import { MappingReview } from "./MappingReview";
import { RuleMatchReview } from "./RuleMatchReview";

// The review of slice 19 Task 8: a fold never hides the work under the hands of the person, no short line says something
// that is not true, and the focus stays in the panel. Synthetic data only.

afterEach(cleanup);

const filesOf = (manifest: Manifest, records: readonly BundleRecord[], without: readonly string[] = []) => {
  const batchOf = new Map(manifest.units.map((unit) => [unitKeyText(unit), unit.batch]));
  return new Map(
    manifest.batches.filter(({ file }) => !without.includes(file)).map(({ file }) => [file, encodeBatchFile(manifest.bundleId, file, records.filter(({ unit }) => batchOf.get(unitKeyText(unit)) === file))]),
  );
};
const EMPTY = { status: "empty" as const };

const TARGET_READ = { search: { status: "idle" }, read: undefined, find: async () => {}, readScheme: async () => {} };

type PageProps = { manifest?: Manifest; records?: readonly BundleRecord[]; mappings?: Mapping[]; start?: [string, MappingChoice][]; isLoaded?: boolean; isMapped?: boolean; without?: string[]; settingsReadable?: boolean };

// The panel with its choices, as App holds them.
function Page({ manifest = MANIFEST, records = RECORDS, mappings = MAPPINGS, start = [], isLoaded = true, isMapped = true, without = [], settingsReadable = true }: PageProps) {
  const [checked] = useState(() => ({ status: "checked" as const, files: filesOf(manifest, records, without), check: { problems: [], manifest }, format: undefined, readAt: "2026-12-30T10:00:00Z", ...(without.length > 0 ? { notLoaded: without } : {}) }));
  const [mapping] = useState(() => ({ status: "ready" as const, mappings, target: TARGET, sources: [], notRead: [] }));
  const [choices, setChoices] = useState<ReadonlyMap<string, MappingChoice>>(() => new Map(start));
  const [review, setReview] = useState(() => reviewMappings(mappings, new Map(start), TARGET));
  const isReady = isLoaded && isMapped;
  const runner = { state: { status: "idle" }, saved: true, missing: [], show: () => {}, readLater: async () => {}, start: async () => undefined, recreate: async () => undefined, download: () => {}, downloadResult: () => {}, forget: () => {} };
  return (
    <ImportPanel
      environment="dev"
      readOnly={false}
      state={(isLoaded ? checked : EMPTY) as never}
      onLoad={() => {}}
      onLoadMap={() => {}}
      mapping={isReady ? mapping : { status: "idle" }}
      review={isReady ? review : undefined}
      onMap={() => {}}
      onChoose={(key, choice) => {
        const next = new Map(choices);
        if (choice) next.set(key, choice);
        else next.delete(key);
        setChoices(next);
        setReview(reviewMappings(mappings, next, TARGET));
      }}
      choices={choices}
      accountId={4471}
      settingsReadable={settingsReadable}
      target={TARGET_READ as never}
      runner={runner as never}
      onClose={() => {}}
    />
  );
}

const insurers: TargetItem[] = [{ id: 1050, name: "Synth Mutual" }];
const lookups: TargetItem[] = [{ id: 10, name: "Synth Flood" }, { id: 11, name: "Synth Flood B" }];
const TARGETS: MappingTarget = { environment: "dev", insurers, lookups, lookupColumns: new Map<number, unknown[]>([[10, [{ position: 0, name: "z" }]], [11, [{ position: 0, name: "a" }]]]), types: undefined };
const base = { candidates: [], uses: [] };
const LOOKUP: Mapping = { ...base, key: "lookup", idKind: "lookup", sourceId: 5, name: "Synth Flood", held: true, columns: [{ position: 0, name: "a" }], rowCount: 3, state: "matched", target: lookups[0] };
const INSURER: Mapping = { ...base, key: "insurer", idKind: "insurer", sourceId: 9, name: "Synth Re", held: true, state: "unresolved", insurer: { sourceId: 9, name: "Synth Re", prefix: "S", policyRefPrefix: "SP", fullname: "Synth Re Limited", regulator: null, tradeDeclaration: null } };

function Review({ mappings, start = [], target = TARGETS }: { mappings: Mapping[]; start?: [string, MappingChoice][]; target?: MappingTarget }) {
  const [choices, setChoices] = useState<ReadonlyMap<string, MappingChoice>>(() => new Map(start));
  return (
    <MappingReview
      schemeName="Synth Home"
      sourceEnvironment="labs"
      environment={target.environment}
      review={reviewMappings(mappings, choices, target)}
      insurers={target.insurers}
      lookups={target.lookups}
      onChoose={(key, choice) =>
        setChoices((current) => {
          const next = new Map(current);
          if (choice) next.set(key, choice);
          else next.delete(key);
          return next;
        })
      }
    />
  );
}

const line = (name: string | RegExp) => screen.getByRole("listitem", { name });
const isHidden = (element: Element | null | undefined) => Boolean(element?.closest("[hidden]"));
const build = () => fireEvent.click(screen.getByRole("button", { name: "Build the proposal" }));
const sourceName = MANIFEST.source!.schemeName;
const reviewTitle = `Mapping review: ${sourceName} to dev`;
const LAST_PICK: [string, MappingChoice] = [keyOf("insurer", 12), { kind: "use", target: TARGET.insurers[0] }];

describe("A fold after a build (C1)", () => {
  it("takes a category id of more than one digit, and folds only on the next press of Build the proposal", async () => {
    const { manifest: built, records } = await builtBundle();
    const manifest = { ...built, scheme: { ...built.scheme, primaryCategory: { sourceId: "", name: "" } } };
    const mappings = buildMappings(manifest, records, TARGET);
    const start = mappings.filter(({ idKind, state }) => idKind === "insurer" && state !== "matched").map(({ key }): [string, MappingChoice] => [key, { kind: "use", target: TARGET.insurers[0] }]);
    render(<Page manifest={manifest} records={records} mappings={mappings} start={start} />);
    build();
    const input = screen.getByLabelText("Category id on dev") as HTMLInputElement;
    input.focus();
    for (const value of ["1", "11", "117"]) {
      expect(isHidden(input)).toBe(false);
      fireEvent.change(input, { target: { value } });
    }
    expect(isHidden(input)).toBe(false);
    expect(document.activeElement).toBe(input);
    expect(targetIdOf(input.closest("li"))).toBe("117");
    build();
    expect(isHidden(input)).toBe(true);
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: /^Import proposal:/ }));
  });

  it("keeps an insurer name open while it becomes valid", () => {
    render(<Page start={[...RESOLVING, [keyOf("insurer", 12), { kind: "use", target: TARGET.insurers[0] }]].filter(([key]) => key !== CALDER.key) as [string, MappingChoice][]} />);
    build();
    fireEvent.click(openRow("Insurer Calder Re").getByRole("radio", { name: "Create from the source record" }));
    const name = openRow("Insurer Calder Re").getByLabelText("Name") as HTMLInputElement;
    name.focus();
    for (const value of ["Calder &", "Calder", "Calder R"]) {
      fireEvent.change(name, { target: { value } });
      expect(isHidden(name)).toBe(false);
    }
    expect(document.activeElement).toBe(name);
  });

  it("keeps the last open item open after its pick, with the focus", () => {
    render(<Page start={[...RESOLVING]} />);
    build();
    const select = openRow("Insurer 12").getByRole("combobox") as HTMLSelectElement;
    select.focus();
    fireEvent.change(select, { target: { value: String(TARGET.insurers[0].id) } });
    expect(isHidden(select)).toBe(false);
    expect(document.activeElement).toBe(select);
  });

  it("keeps the last open item open after Create from the source record", () => {
    render(<Page start={[...RESOLVING, LAST_PICK].filter(([key]) => key !== CALDER.key) as [string, MappingChoice][]} />);
    build();
    const create = openRow("Insurer Calder Re").getByRole("radio", { name: "Create from the source record" });
    create.focus();
    fireEvent.click(create);
    expect(isHidden(create)).toBe(false);
    expect(isHidden(openRow("Insurer Calder Re").getByLabelText("Name"))).toBe(false);
    expect(document.activeElement).toBe(create);
  });

  it("keeps the fields of a kept insurer with a problem open while the person corrects them", () => {
    render(<Review mappings={[INSURER]} start={[["insurer", { kind: "create", insurer: { ...INSURER.insurer!, name: "Synth & Re" } }]]} />);
    const name = screen.getByLabelText("Name") as HTMLInputElement;
    name.focus();
    fireEvent.change(name, { target: { value: "Synth" } });
    expect(isHidden(name)).toBe(false);
  });
});
const CALDER = MAPPINGS.find(({ name }) => name === "Calder Re")!;

describe("The words of a shared line", () => {
  const type = (id: number, name = `Made-up type ${id}`) => ({ kind: "condition-type" as const, sourceId: id, name, held: false });
  const typesOf = (references: Manifest["references"], target: MappingTarget) => buildMappings({ ...MANIFEST, references } as Manifest, [], target).filter(({ idKind }) => idKind === "condition-type");

  it("R1: says that the names of the types are not checked where Assist has no type table", () => {
    const target: MappingTarget = { ...TARGETS, environment: "labs", types: undefined };
    render(<Review mappings={typesOf([type(1), type(2)], target)} target={target} />);
    const shared = within(line("2 condition types, Matched"));
    expect(shared.getByText("same id, names not checked")).toBeTruthy();
    expect(shared.queryByText(/all on labs/)).toBeNull();
  });

  it("R1: gives a renamed type its own line, with the reason", () => {
    const row = (id: number, name: string) => ({ id, name, kind: "condition-type" as const });
    const target: MappingTarget = { ...TARGETS, types: [row(1, "Made-up type 1"), row(2, "Made-up type 2"), row(64, "Has Tag")] };
    render(<Review mappings={typesOf([type(1), type(2), type(64, "Has Group")], target)} target={target} />);
    expect(within(line("2 condition types, Matched")).getByText("all on dev")).toBeTruthy();
    const renamed = within(line("Condition type Has Group"));
    expect(renamed.getByText("Has Tag")).toBeTruthy();
    expect(renamed.getByText("renamed by SchemeServe, same id")).toBeTruthy();
  });

  it("O3: names an item that the person changed to a create", () => {
    const many = Array.from({ length: 6 }, (_, index): Mapping => ({ ...LOOKUP, key: `l${index}`, sourceId: index + 1, name: `Synth table ${index + 1}` }));
    render(<Review mappings={many} />);
    fireEvent.click(openRow("Lookup Synth table 2").getByRole("radio", { name: "Create it from the bundle" }));
    fireEvent.click(screen.getByRole("button", { name: "Hide 6 lookups, Matched" }));
    const shared = within(line("6 lookups, Matched"));
    expect(shared.getAllByText(/1 to create/).filter((item) => !isHidden(item))).toHaveLength(1);
    expect(shared.getAllByText("Create").filter((item) => !isHidden(item))).toHaveLength(1);
  });

  it("R2: counts the rules that make a second rule with the same content, as a warning, in the line and in the folded card", () => {
    const rows = Array.from({ length: 6 }, (_, index) => ({ key: `k${index}`, label: `Rule ${index}`, match: "none", choice: "add", priority: 1, sourcePriority: 1, priorityValid: true, near: [], ...(index === 2 ? { duplicateOf: 77 } : {}) })) as unknown as RuleMatchRow[];
    render(<RuleMatchReview match={{ rows, unverified: [] } as never} edits={{} as ImportEdits} onEdit={() => {}} />);
    const text = /1 adds a second rule with the same content/;
    expect(within(screen.getByRole("list", { name: "Rule match" })).getByText(text).className).toContain("warning");
    fireEvent.click(screen.getByRole("button", { name: /^Hide Rules of the bundle/ }));
    expect(screen.getAllByText(text).some((item) => !isHidden(item))).toBe(true);
  });
});

describe("The rules of a shared line", () => {
  const rule = (index: number, isSecond: boolean) => ({ key: `k${index}`, label: `Rule ${index}`, match: "none", choice: "add", priority: 1, sourcePriority: 1, priorityValid: true, near: [], ...(isSecond ? { duplicateOf: 77 } : {}) }) as unknown as RuleMatchRow;
  const review = (second: readonly number[]) => <RuleMatchReview match={{ rows: [0, 1, 2, 3, 4, 5].map((index) => rule(index, second.includes(index))), unverified: [] } as never} edits={{} as ImportEdits} onEdit={() => {}} />;
  const names = () => within(screen.getByRole("list", { name: "6 rules have no match" })).getAllByRole("listitem").map((item) => item.getAttribute("aria-label"));

  it("start with those that add a second rule, and keep their order until the line opens again", () => {
    const view = render(review([3, 5]));
    fireEvent.click(screen.getByRole("button", { name: "Show 6 rules have no match" }));
    const first = ["Rule 3", "Rule 5", "Rule 0", "Rule 1", "Rule 2", "Rule 4"];
    expect(names()).toEqual(first);
    // A typed priority changes which rules have the same content.
    view.rerender(review([1]));
    expect(names()).toEqual(first);
    fireEvent.click(screen.getByRole("button", { name: "Hide 6 rules have no match" }));
    fireEvent.click(screen.getByRole("button", { name: "Show 6 rules have no match" }));
    expect(names()[0]).toBe("Rule 1");
  });
});

describe("The choices of a row", () => {
  it("R4: does not offer the match by name that has other columns, after a pick of another lookup", () => {
    render(<Review mappings={[{ ...LOOKUP, state: "choice", target: undefined, candidates: [lookups[0]], otherColumns: [10], reason: "Other columns." }]} />);
    const names = () => openRow("Lookup Synth Flood").getAllByRole("radio").map((radio) => radio.getAttribute("aria-label"));
    const before = names();
    expect(before.some((name) => name?.startsWith("Use"))).toBe(false);
    fireEvent.click(screen.getByRole("radio", { name: "Pick another lookup" }));
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "11" } });
    expect(names()).toEqual(before);
  });

  it("R5: gives the focus to the list after Undo in a row with only a list", () => {
    render(<Review mappings={[{ ...INSURER, insurer: undefined, held: false }]} />);
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "1050" } });
    const undo = screen.getByRole("button", { name: "Undo" });
    undo.focus();
    fireEvent.click(undo);
    expect(document.activeElement).toBe(screen.getByRole("combobox"));
  });

  it("O1: says that the match by name applies until the pick", () => {
    render(<Review mappings={[LOOKUP]} />);
    const text = "The match by name applies until you pick an item.";
    fireEvent.click(openRow("Lookup Synth Flood").getByRole("radio", { name: "Pick another lookup" }));
    expect(screen.getByText(text)).toBeTruthy();
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "11" } });
    expect(screen.queryByText(text)).toBeNull();
  });

  it("O1: says that the import creates a lookup with no match until the pick", () => {
    render(<Review mappings={[{ ...LOOKUP, state: "create", target: undefined }]} start={[["lookup", { kind: "create", empty: true }]]} />);
    fireEvent.click(openRow("Lookup Synth Flood").getByRole("radio", { name: "Pick another lookup" }));
    expect(screen.getByText("No name matches, so the import creates it from the bundle until you pick an item.")).toBeTruthy();
  });

  it("O2: brings the edited fields of an insurer back, and shows them open", () => {
    render(<Review mappings={[INSURER]} start={[["insurer", { kind: "create" }]]} />);
    const row = () => openRow("Insurer Synth Re");
    fireEvent.click(row().getByRole("button", { name: "Edit fields" }));
    fireEvent.change(row().getByLabelText("Fullname"), { target: { value: "Synth Edited" } });
    fireEvent.click(row().getByRole("radio", { name: "Pick another insurer" }));
    fireEvent.change(row().getByRole("combobox"), { target: { value: "1050" } });
    fireEvent.click(row().getByRole("radio", { name: "Create from the source record" }));
    const field = row().getByLabelText("Fullname") as HTMLInputElement;
    expect(field.value).toBe("Synth Edited");
    expect(isHidden(field)).toBe(false);
  });

  it("O4: keeps the row of a broken lookup open, with the focus, after a pick", () => {
    render(<Review mappings={[{ ...LOOKUP, held: false, columns: undefined, state: "broken", broken: "gone", target: undefined, reason: "Broken on the source too." }]} />);
    const select = openRow("Lookup Synth Flood").getByRole("combobox");
    select.focus();
    fireEvent.change(select, { target: { value: "11" } });
    expect(document.activeElement).toBe(select);
    expect(isHidden(select)).toBe(false);
    expect(targetIdOf(line("Lookup Synth Flood"))).toBe("11");
  });

  it("counts in the heading of the broken group only what is still broken after a pick", () => {
    const broken: Mapping = { ...LOOKUP, held: false, columns: undefined, state: "broken", broken: "gone", target: undefined };
    render(<Review mappings={[broken, { ...broken, key: "lookup-2", sourceId: 6, name: "Synth Fire" }]} />);
    const heading = () => screen.getByRole("heading", { name: /^Broken on the source too/ }).textContent;
    expect(heading()).toBe("Broken on the source too 2");
    fireEvent.change(openRow("Lookup Synth Flood").getByRole("combobox"), { target: { value: "11" } });
    expect(heading()).toBe("Broken on the source too 1");
    expect(screen.getByRole("button", { name: "1 broken on the source too" })).toBeTruthy();
  });

  it("O6: says in the folded row that the rows of a reused lookup are not compared", () => {
    render(<Review mappings={[LOOKUP]} />);
    expect(screen.queryByRole("radiogroup")).toBeNull();
    expect(within(line("Lookup Synth Flood")).getByText("reused, rows not compared")).toBeTruthy();
  });
});

describe("The steps of the page", () => {
  it("keep the bundle open after the choice to leave out its settings, when the step was folded before", async () => {
    const { manifest, records } = await builtBundle();
    const props = { manifest, records, mappings: buildMappings(manifest, records, TARGET), settingsReadable: false };
    const view = render(<Page {...props} isMapped={false} />);
    fireEvent.click(screen.getByRole("radio", { name: "An existing scheme" }));
    fireEvent.click(screen.getByRole("button", { name: "Map to dev" }));
    view.rerender(<Page {...props} />);
    expect(screen.queryByRole("button", { name: "Map to dev" })).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: "A new scheme" }));
    const box = screen.getByRole("checkbox", { name: "Create the scheme without its settings" }) as HTMLInputElement;
    box.focus();
    fireEvent.click(box);
    expect(box.checked).toBe(true);
    expect(isHidden(box)).toBe(false);
    expect(document.activeElement).toBe(box);
  });

  it("R5: give the focus to the heading of the bundle after a load", () => {
    const view = render(<Page isLoaded={false} />);
    screen.getByRole("button", { name: "Choose a file" }).focus();
    view.rerender(<Page isMapped={false} />);
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: `Bundle of ${sourceName}` }));
  });

  it("O5: describe only the loaded batches in the folded line of the bundle", () => {
    const { file } = MANIFEST.batches.at(-1)!;
    const view = render(<Page without={[file]} isMapped={false} />);
    fireEvent.click(screen.getByRole("checkbox", { name: "Import only these batches" }));
    fireEvent.click(screen.getByRole("button", { name: "Map to dev" }));
    view.rerender(<Page without={[file]} />);
    const units = MANIFEST.units.filter(({ batch }) => batch !== file).length;
    const count = MANIFEST.batches.length;
    expect(screen.getByText(new RegExp(`: ${units} units in ${count - 1} of ${count} batch files\\.`))).toBeTruthy();
  });

  it("name an empty lookup in the folded line of the review", () => {
    render(<Page start={[...RESOLVING, LAST_PICK]} />);
    build();
    const shown = within(screen.getByRole("region", { name: reviewTitle })).getAllByText(/^\d+ mappings:/).find((item) => !isHidden(item));
    expect(shown?.textContent).toContain("empty, with no rows");
  });
});
