// @vitest-environment jsdom
import { publishWarning } from "../../jobs/import/publish-warning";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { addPlan } from "../../../test/add-pages";
import { BLOCKED_UNITS, MANIFEST, plan, RESOLVING, TARGET } from "../../../test/import-plan";
import { TARGET_SCHEME_ID } from "../../../test/target-scheme";
import { addEntry, emptyImportMap, type ImportMap } from "../../domain/bundle/import-map";
import { NO_EDITS, planUnitKey, type ImportPlan } from "../../domain/bundle/import-plan";
import { mappingKey } from "../../domain/bundle/mapping";
import type { StepResult, StepState } from "../../domain/proposal";
import { proposalReply } from "../../jobs/import/words";
import { ImportProposal } from "./ImportProposal";
import { STEP_TEXT } from "../../jobs/import/import-steps";

// Slice 13 Task 4, review: Publish runs before the rules. When a published scheme does not have each rule, rating, or
// endorsement of the import, the result says so at its top, on every environment. Synthetic data only.

afterEach(cleanup);

const SET_KEY = planUnitKey({ kind: "question-set", sourceId: 900 });

function published(map: ImportMap, key = `publish:${SET_KEY}`): ImportMap {
  return addEntry(map, { key, idKind: "question-set", sourceId: null, name: "Published question set", targetId: 77, how: "created" });
}

function created(map: ImportMap, idKind: "rule" | "endorsement", sourceId: number, targetId: number): ImportMap {
  return addEntry(map, { key: mappingKey(idKind, sourceId), idKind, sourceId, name: `${idKind} ${sourceId}`, targetId, how: "created" });
}

const importPlan = () => plan(RESOLVING, { leftOutUnits: BLOCKED_UNITS, publish: true });

// The source ids of the kept units of the steps of one kind.
function idsOf(built: ImportPlan, kind: "rules" | "endorsements"): number[] {
  const steps = built.steps.filter((step) => step.kind === kind && step.included).map(({ n }) => n);
  const left = new Set(built.leftOut.map(({ key }) => key));
  return Object.entries(built.unitSteps).flatMap(([key, at]) => (!left.has(key) && at.some((n) => steps.includes(n)) ? [(JSON.parse(key) as [string, string, number])[2]] : []));
}

function complete(built: ImportPlan, without: number[] = []): ImportMap {
  let map = published(emptyImportMap(MANIFEST.bundleId, "dev"));
  let id = 3000;
  for (const sourceId of idsOf(built, "endorsements")) map = created(map, "endorsement", sourceId, (id += 1));
  for (const sourceId of idsOf(built, "rules")) if (!without.includes(sourceId)) map = created(map, "rule", sourceId, (id += 1));
  return map;
}

type Shown = { map: ImportMap; states?: Partial<Record<string, StepState>>; messages?: Partial<Record<string, string>>; missing?: string[]; environment?: "dev" | "live" };

function show(built: ImportPlan, { map, states = {}, messages = {}, missing = [], environment = "dev" }: Shown): string | undefined {
  const steps = built.steps.map((step): StepResult => ({ n: step.n, state: states[step.kind] ?? "done", ...(messages[step.kind] ? { message: messages[step.kind] } : {}) }));
  const run = {
    state: { status: "finished" as const, run: { result: { steps, readBack: [], sideEffects: [] }, loadAgain: false } },
    map,
    saved: true,
    onConfirm: vi.fn(),
    onDownload: vi.fn(),
    missing: missing.map((key) => ({ key, label: "rule", targetId: 1, n: 1 })),
    onRecreate: vi.fn(),
  };
  render(<ImportProposal plan={built} issues={[]} environment={environment} targetInsurers={TARGET.insurers} edits={NO_EDITS} onEdit={vi.fn()} run={run} />);
  const alert = screen.queryByRole("alert");
  if (alert) expect(alert.previousElementSibling?.querySelector("h3")?.textContent).toBe("Result");
  return alert?.textContent ?? undefined;
}

describe("the result of an import that published the scheme and did not complete", () => {
  const CONTINUE = "Press Confirm again to continue the import, or disable the scheme in SchemeServe.";

  it.each(["dev", "live"] as const)("warns at the top on %s when a rules step failed", (environment) => {
    const built = importPlan();
    const rules = idsOf(built, "rules");
    expect(rules.length).toBeGreaterThan(0);
    expect(show(built, { map: complete(built, [rules[0]]), states: { rules: "failed" }, environment })).toBe(
      `Scheme Synth Home is published, but this import is not complete. Created: ${rules.length - 1} of ${rules.length} ${rules.length === 1 ? "rule" : "rules"}. Quotes can go through without the missing rules. ${CONTINUE}`,
    );
  });

  it("warns when the rules step did not run, and when a done rules step did not move a rule", () => {
    const built = importPlan();
    const map = complete(built, idsOf(built, "rules"));
    expect(show(built, { map, states: { rules: "not run" } })).toContain("Quotes can go through without the missing rules.");
    cleanup();
    expect(show(built, { map })).toContain("Quotes can go through without the missing rules.");
  });

  it("names the missing endorsements with the rules", () => {
    const built = importPlan();
    const count = idsOf(built, "endorsements").length;
    expect(count).toBeGreaterThan(1);
    const text = show(built, { map: published(emptyImportMap(MANIFEST.bundleId, "dev")), states: { endorsements: "failed", rules: "not run" } });
    expect(text).toContain(`, 0 of ${count} endorsements. Quotes can go through without the missing rules and endorsements.`);
  });

  it("counts a rule that is no longer on the target as missing", () => {
    const built = importPlan();
    const [rule] = idsOf(built, "rules");
    expect(show(built, { map: complete(built), states: { rules: "failed" }, missing: [mappingKey("rule", rule)] })).toContain("missing rules");
  });

  it("warns after the first publish of two when the question-set step then fails", () => {
    const built = importPlan();
    const map = published(emptyImportMap(MANIFEST.bundleId, "dev"), `publish1:${SET_KEY}`);
    expect(show(built, { map, states: { "question-set": "failed", publish: "not run", rules: "not run" } })).toContain("is published, but this import is not complete.");
  });

  it("says that the publish has no clear answer", () => {
    const built = importPlan();
    const text = show(built, { map: emptyImportMap(MANIFEST.bundleId, "dev"), states: { publish: "outcome unknown", rules: "not run" }, messages: { publish: STEP_TEXT.publishUnknown } });
    expect(text).toMatch(/^SchemeServe gave no clear answer to the publish of scheme Synth Home, so it can be published\. This import is not complete\./);
  });

  it("says that the scheme is disabled only when the import created it as disabled", () => {
    const built = importPlan();
    built.scheme.fields = [...built.scheme.fields.filter(({ name }) => name !== "disabled"), { name: "disabled", value: true }];
    const map = complete(built, idsOf(built, "rules"));
    expect(show(built, { map, states: { rules: "failed" } })).toMatch(/The import created the scheme as disabled\. Keep it disabled until the import is complete\. Press Confirm again to continue the import\.$/);
    cleanup();
    // A run that creates one item again did not check the scheme, so the state is not known.
    expect(show(built, { map, messages: { scheme: STEP_TEXT.onlyOther } })).toContain(`If the scheme is enabled, quotes can go through without the missing rules. ${CONTINUE}`);
  });

  it("does not warn when each item is created, or when the scheme is not published", () => {
    const built = importPlan();
    expect(show(built, { map: complete(built) })).toBeUndefined();
    cleanup();
    expect(show(built, { map: emptyImportMap(MANIFEST.bundleId, "dev"), states: { publish: "failed", rules: "not run" }, messages: { publish: STEP_TEXT.publishNotSent } })).toBeUndefined();
  });

  it("warns for the ratings of a step that failed, and not for ratings that go in files", () => {
    const built = importPlan();
    const n = built.steps.length + 1;
    built.steps = [...built.steps, { ...built.steps[0], n, key: "ratings", kind: "ratings", title: "Ratings", count: 2, included: true }];
    for (const sourceId of [6101, 6102]) built.unitSteps[planUnitKey({ kind: "rating", sourceId })] = [n];
    const map: ImportMap = { ...complete(built), postedRatings: [{ sourceId: 6101, targetId: 9101 }] };
    expect(show(built, { map, states: { ratings: "failed" } })).toContain("Created: 1 of 2 ratings. Quotes can go through without the missing ratings.");
    cleanup();
    expect(show(built, { map })).toBeUndefined();
  });

  it("does not count a rating that Confirm never posts", () => {
    const built = importPlan();
    const n = built.steps.length + 1;
    built.steps = [...built.steps, { ...built.steps[0], n, key: "ratings", kind: "ratings", title: "Ratings", count: 2, included: true }];
    const [first, other] = [6101, 6102].map((sourceId) => planUnitKey({ kind: "rating", sourceId }));
    for (const key of [first!, other!]) built.unitSteps[key] = [n];
    built.ratings = [{ key: first, post: { post: true } }, { key: other, post: { post: false, reason: "file" } }] as never;
    const steps = built.steps.map(({ n: step, kind }): StepResult => ({ n: step, state: kind === "ratings" ? "failed" : "done" }));
    const text = publishWarning({ plan: built, run: { result: { steps, readBack: [], sideEffects: [] }, loadAgain: false }, map: complete(built), missing: [], hasRatingFiles: false });
    expect(text).toContain("Created: 0 of 1 rating.");
  });
});

describe("the text of an import into an existing scheme", () => {
  const EDITS = { pageRenames: { Limit: "LimitNew" }, questionNamesScheme: TARGET_SCHEME_ID };
  const FALSE_TEXT = /does not change its question set/;

  function text(built: ImportPlan): string {
    render(<ImportProposal plan={built} issues={[]} environment="dev" targetInsurers={TARGET.insurers} edits={NO_EDITS} onEdit={vi.fn()} />);
    return screen.getByText(/^This import adds to the existing scheme/).textContent ?? "";
  }

  it.each([
    [true, "It adds pages to its question set and publishes the set."],
    [false, "It adds pages to its question set and does not publish them."],
  ])("names the added pages (Publish %s)", (publish, sentence) => {
    const built = addPlan({ edits: { ...EDITS, publish } });
    expect(built.steps.find(({ kind }) => kind === "question-set")?.included).toBe(true);
    const shown = text(built);
    expect(shown).toContain(`${sentence} It adds no insurer to the scheme.`);
    expect(shown).not.toMatch(FALSE_TEXT);
    const reply = proposalReply({ ...built, ready: true }, "dev");
    expect(reply).toContain(sentence);
    expect(reply).not.toMatch(FALSE_TEXT);
  });

  it("names a publish of pages that an earlier run saved", () => {
    const built = addPlan({ edits: { ...EDITS, publish: true } });
    built.steps = built.steps.map((step) => (step.kind === "question-set" ? { ...step, included: false } : step));
    expect(text(built)).toContain("It publishes the pages that an earlier run saved in its question set.");
  });

  it("says that the question set does not change when no included step changes it", () => {
    const built = addPlan({ edits: EDITS });
    built.steps = built.steps.filter(({ kind }) => kind !== "question-set" && kind !== "publish");
    expect(text(built)).toContain("It does not change its question set. It adds no insurer to the scheme.");
  });
});
