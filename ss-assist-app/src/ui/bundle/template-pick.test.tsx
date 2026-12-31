// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { ComponentType, ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fakeAccessToken, fakeFetch, json } from "../../../test/fake-fetch";
import { openRow } from "../../../test/review-rows";
import { OFFSET, TARGET } from "../../../test/import-plan";
import { mappingKey, type MappingChoice, type ReviewedMapping } from "../../domain/bundle/mapping";
import { TEMPLATE_PICK_TEXT, type TemplatePickItem } from "../../domain/bundle/template-pick";
import { openCookieSession } from "../../client/cookie-session";
import { SourceReaderProvider } from "../parts/source-reader";
import { MappingReview } from "./MappingReview";

// Slice 10 Task 11: the mapping review offers a template in place of a template id that the bundle does not hold.
// Synthetic data only.

afterEach(cleanup);

const KEY_777 = mappingKey("template", 777);
const KEY_31 = mappingKey("template", 31);

const UNHELD: ReviewedMapping = {
  key: KEY_777,
  idKind: "template",
  sourceId: 777,
  name: "",
  state: "unresolved",
  byName: "unresolved",
  candidates: [],
  held: false,
  reason: "The bundle does not hold this template.",
  problems: [],
  uses: [{ unit: { kind: "page", sourceId: "p-5" }, label: "Question Docs on page Wording" }],
};

const HELD_ITEM: TemplatePickItem = { value: `held:${KEY_31}`, label: "Schedule (bundle template 31)", choice: { kind: "held", key: KEY_31 } };
const SCHEME_ITEM: TemplatePickItem = { value: `id:${777 + OFFSET}`, label: `Synth wording (dev ${777 + OFFSET})`, choice: { kind: "use", target: { id: 777 + OFFSET, name: "Synth wording" } } };

function renderRow(
  mapping: ReviewedMapping,
  templates: readonly TemplatePickItem[] | undefined,
  onChoose: (key: string, choice: MappingChoice | undefined) => void = () => {},
  mappedTemplates?: ReadonlyMap<string, number>,
  wrapper?: ComponentType<{ children: ReactNode }>,
) {
  const counts = { matched: 0, choice: 0, create: 0, unresolved: 0, broken: 0 };
  counts[mapping.state] += 1;
  render(
    <MappingReview
      schemeName="Synth Home"
      sourceEnvironment="labs"
      environment="dev"
      review={{ mappings: [mapping], counts }}
      insurers={TARGET.insurers}
      lookups={TARGET.lookups}
      {...(templates ? { templates } : {})}
      {...(mappedTemplates ? { mappedTemplates } : {})}
      onChoose={onChoose}
    />,
    { wrapper },
  );
}

describe("The mapping review: a template in place of one that the bundle does not hold", () => {
  it("offers only the listed templates, and gives the choice of the person", () => {
    const onChoose = vi.fn();
    renderRow(UNHELD, [HELD_ITEM], onChoose);
    const picker = screen.getByRole("combobox", { name: /Template on dev in place of template 777/ });
    const options = within(picker).getAllByRole("option").map((option) => option.textContent);
    expect(options).toEqual([TEMPLATE_PICK_TEXT.pick, "Schedule (bundle template 31)"]);
    fireEvent.change(picker, { target: { value: HELD_ITEM.value } });
    expect(onChoose).toHaveBeenCalledWith(KEY_777, { kind: "held", key: KEY_31 });
    fireEvent.change(picker, { target: { value: "" } });
    expect(onChoose).toHaveBeenLastCalledWith(KEY_777, undefined);
  });

  it("shows the picked template of the target scheme, and Undo", () => {
    const onChoose = vi.fn();
    renderRow({ ...UNHELD, state: "matched", target: SCHEME_ITEM.choice.kind === "use" ? SCHEME_ITEM.choice.target : undefined, choice: SCHEME_ITEM.choice, chosen: true }, [SCHEME_ITEM], onChoose);
    openRow("Template 777");
    expect((screen.getByRole("combobox", { name: /Template on dev/ }) as HTMLSelectElement).value).toBe(SCHEME_ITEM.value);
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(onChoose).toHaveBeenCalledWith(KEY_777, undefined);
  });

  it("has View for the picked template of the target scheme, and not for a template of the bundle", () => {
    const opened = openCookieSession({ cookie: `ss_access=${fakeAccessToken()}`, hostname: "acme.dev.schemeserve.com" });
    if (!opened.ok) throw new Error("no session");
    const fake = fakeFetch(() => json(404, {}));
    const page = ({ children }: { children: ReactNode }) => (
      <SourceReaderProvider session={opened.session} fetch={fake.fetch} onSessionEnded={() => {}}>
        {children}
      </SourceReaderProvider>
    );
    const views = () => screen.queryAllByRole("button", { name: /^View / }).map((one) => one.getAttribute("aria-label"));
    renderRow({ ...UNHELD, choice: HELD_ITEM.choice, chosen: true }, [HELD_ITEM], () => {}, undefined, page);
    expect(views()).toEqual([]);
    cleanup();
    renderRow({ ...UNHELD, choice: SCHEME_ITEM.choice, chosen: true }, [SCHEME_ITEM], () => {}, undefined, page);
    expect(views()).toEqual(["View Synth wording"]);
    expect(fake.calls).toEqual([]);
  });

  it("says so when no template can be picked", () => {
    renderRow(UNHELD, []);
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(screen.getByText(TEMPLATE_PICK_TEXT.none)).toBeTruthy();
  });

  it("shows no picker and no note while the list is not known, such as while the target read runs in existing mode", () => {
    renderRow(UNHELD, undefined);
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(screen.queryByText(TEMPLATE_PICK_TEXT.none)).toBeNull();
  });

  it("says that the import map uses a template from an earlier run, in place of the picker", () => {
    renderRow(UNHELD, [HELD_ITEM], () => {}, new Map([[KEY_777, 70031]]));
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(screen.getByText(TEMPLATE_PICK_TEXT.inMap(70031))).toBeTruthy();
    expect(TEMPLATE_PICK_TEXT.inMap(70031)).toBe("The import map uses template 70031 from an earlier run.");
  });

  it("offers no picker for a held template", () => {
    renderRow({ ...UNHELD, key: KEY_31, sourceId: 31, name: "Schedule", held: true, state: "create", byName: "create" }, [HELD_ITEM]);
    expect(screen.queryByRole("combobox")).toBeNull();
  });
});
