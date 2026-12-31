import { useEffect, useMemo, useState } from "react";
import { importMapTarget, withEndorsementMatches } from "../../domain/bundle/endorsement-update";
import type { ImportMap } from "../../domain/bundle/import-map";
import { createdScheme } from "../../domain/bundle/later-batch";
import { existingTargetReview, reviewMappings, type MappingChoice, type MappingReview } from "../../domain/bundle/mapping";
import { mappedRiskGroups, riskGroupItems } from "../../domain/bundle/risk-group-map";
import { existingTargetOf } from "../../domain/bundle/target-scheme";
import { mappedTemplateIds, templatePickItems, withTemplatePicks, type TemplatePickMode } from "../../domain/bundle/template-pick";
import type { BundleRecord, Manifest } from "../../domain/bundle/types";
import type { EnvironmentName } from "../../domain/environments";
import type { ImportState } from "./useImport";
import type { MappingRead } from "./useMapping";
import type { TargetChooser } from "./useTargetScheme";

// The target of an import and the mapping review for it (slice 19 Task 7). useImportChoices calls it. The state is the
// choice of a new or an existing scheme. There is no choice when an earlier run created the scheme. It goes when the panel closes and with each new load.

export type TargetMode = "new" | "existing";

export type ImportTarget = Pick<TargetChooser, "search" | "read" | "find" | "readScheme"> & Partial<Pick<TargetChooser, "ruleReads" | "readRules">>;

type Options = {
  environment: EnvironmentName;
  state: ImportState;
  // The manifest of a bundle with no problem, and its records.
  manifest: Manifest | undefined;
  records: readonly BundleRecord[];
  mapping: MappingRead;
  // The review of the mappings with the person's choices, for a new scheme.
  given: MappingReview | undefined;
  choices: ReadonlyMap<string, MappingChoice>;
  target: ImportTarget | undefined;
  // The import map in this browser, and the import map of the build.
  map: ImportMap | undefined;
  planMap: ImportMap | undefined;
  // True while a run is going. Its saves change the import map in this browser.
  running: boolean;
};

export function useImportReview({ environment, state, manifest, records, mapping, given, choices, target, map, planMap, running }: Options) {
  // Slice 10 Task 4: "A new scheme" or "An existing scheme". A new load starts with a new scheme.
  const [targetMode, setTargetMode] = useState<TargetMode>("new");
  useEffect(() => setTargetMode("new"), [state]);
  // Slice 10 Task 4: the import map of the bundle can name an existing target. The choice is then fixed to it, so that a
  // later batch adds to the same scheme, and Assist reads that scheme.
  const fixedId = manifest && map ? existingTargetOf(manifest, map)?.targetId : undefined;
  // The scheme that an earlier run created. The import goes on in it, so the person has no choice of the target. During a
  // run, the map of the build tells it, because the map in this browser gets the scheme of the run itself.
  const runMap = running ? planMap : map;
  const created = manifest && runMap?.environment === environment ? createdScheme(manifest, runMap) : undefined;
  const isContinued = created !== undefined;
  useEffect(() => {
    if (isContinued) setTargetMode("new");
  }, [isContinued]);
  const existingMode = target !== undefined && !isContinued && (fixedId !== undefined || targetMode === "existing");
  const targetRead = target?.read;
  const readScheme = target?.readScheme;
  useEffect(() => {
    if (fixedId !== undefined && readScheme && targetRead?.schemeId !== fixedId) void readScheme(fixedId);
  }, [fixedId, readScheme, targetRead?.schemeId]);
  const targetScheme = existingMode && targetRead?.status === "ready" && (fixedId === undefined || targetRead.schemeId === fixedId) ? targetRead.target : undefined;
  // Slice 10 Task 6: in existing mode each risk group maps by exact name to a risk group of the target scheme, or to
  // the person's pick (risk-group-map.ts).
  const riskReview = useMemo(
    () =>
      given && manifest && targetScheme && mapping.status === "ready"
        ? reviewMappings(mapping.mappings, choices, { ...mapping.target, riskGroups: riskGroupItems(targetScheme), mappedRiskGroups: mappedRiskGroups(map, manifest.bundleId, environment) })
        : given,
    [given, manifest, choices, targetScheme, mapping, map, environment],
  );
  // Slice 10 Task 9: in existing mode a held endorsement maps to the target endorsement of the same identifier and
  // insurer. The mapping review shows it with the title from the target read. The plan makes the same match with the
  // same import map: the map of the build, else the map in this browser, which becomes the map of the build.
  const matchMap = planMap ?? map;
  const matchedReview = useMemo(
    () => (riskReview && targetScheme && manifest ? withEndorsementMatches(riskReview, records, targetScheme, importMapTarget(matchMap, manifest.bundleId, environment)) : riskReview),
    [riskReview, records, targetScheme, manifest, matchMap, environment],
  );
  // Slice 10 Task 11: a template in place of a template id that the bundle does not hold. For a new scheme, a held
  // template of the bundle. In existing mode, a template of the target scheme, once Assist has read it.
  // Each template of the target scheme shows its insurer, from the insurers that Assist read from the target.
  const pickTemplates = existingMode ? targetScheme?.templates : undefined;
  const pickInsurers = mapping.status === "ready" ? mapping.target.insurers : undefined;
  const pickMode = useMemo<TemplatePickMode | undefined>(
    () => (!existingMode ? { kind: "new" } : pickTemplates ? { kind: "existing", templates: pickTemplates, ...(pickInsurers ? { insurers: pickInsurers } : {}) } : undefined),
    [existingMode, pickTemplates, pickInsurers],
  );
  // The picks apply to the final review: after the risk groups (Task 6) and the endorsement matches (Task 9).
  const review = useMemo(() => matchedReview && withTemplatePicks(matchedReview, pickMode), [matchedReview, pickMode]);
  const templateItems = useMemo(() => (review ? templatePickItems(review.mappings, pickMode) : []), [review, pickMode]);
  // A template id that the import map of this bundle already holds shows that target in place of the picker.
  const pickMap = manifest && map && map.bundleId === manifest.bundleId && map.environment === environment ? map : undefined;
  const mappedTemplates = useMemo(() => (review ? mappedTemplateIds(pickMap, review.mappings) : new Map<string, number>()), [review, pickMap]);
  const importMapKeys = useMemo(() => new Set(pickMap?.entries.map(({ key }) => key)), [pickMap]);
  // In existing mode the mapping review offers only the insurers of the target scheme for an insurer (Part A).
  // The list is the same object until a read changes it, so that the view does not build its pickers again.
  const insurers = useMemo(
    () => (mapping.status === "ready" ? (targetScheme ? mapping.target.insurers.filter(({ id }) => targetScheme.insurers.includes(id)) : mapping.target.insurers) : []),
    [mapping, targetScheme],
  );
  // The review as the page shows it. The plan takes `review`.
  const isReady = manifest !== undefined && mapping.status === "ready";
  const shown = useMemo(
    () => (isReady && review ? (existingMode ? existingTargetReview(review, targetScheme, environment) : review) : undefined),
    [isReady, review, existingMode, targetScheme, environment],
  );

  return {
    targetMode,
    chooseTarget: setTargetMode,
    fixedId,
    continued: created && { name: created.name, schemeId: created.targetId },
    existingMode,
    targetScheme,
    review,
    shown,
    // The items that the pickers of the review offer. The templates are undefined while the list is not known.
    offered: { insurers, lookups: mapping.status === "ready" ? mapping.target.lookups : [], templates: pickMode ? templateItems : undefined },
    mappedTemplates,
    importMapKeys,
    // The import map in this browser, when it is of this bundle on this environment.
    ownMap: pickMap,
  };
}
