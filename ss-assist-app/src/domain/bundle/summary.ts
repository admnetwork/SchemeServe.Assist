import { batchOverLimit } from "./batch";
import { HISTORIC_SIGNALS, HISTORIC_TEXT } from "./historic";
import { isUndefinedSettingKey, SCHEME_LEFT_OUT_TEXT } from "./scheme-record";
import { NO_RATINGS_TEXT, NO_RULES_TEXT, sourceSchemeName } from "./origin";
import type { BuiltFileKind, BundleFrom, BundleKind, CutItem, LookupFrom, Manifest, ManifestRating, ReferenceKind, SourceId, UnitKey, UnitKind, UnmovedItem } from "./types";

// summary.md: the cut, the counts, the references, and the unmoved list in words, for a person who reviews a bundle
// before import. Plan: docs/specs/doing/slice-7-scheme-export-import-plan.md, Task 3.
// It holds only what the manifest holds: no record body, no user name, no account, and no token.
// Names come from scheme configuration, so each name is escaped for Markdown.

export const SUMMARY_TEXT = {
  // Nic, 2026-11-30: such keys are kept, so that settings that other Core services read still move.
  undefinedSettings: "Settings that SchemesApi does not define, kept as on the source. Check each one on the target",
  names:
    "This bundle can hold staff names from scheme configuration, such as a user list or an assignee list in a rule, or a name in a lookup. Keep the files safe.",
  mainAlways: "Main and every main page always go with the cut.",
  noUnmoved: "Every unit of the cut is in the bundle.",
  noReferences: "No unit refers to an item outside the bundle.",
  noName: "(no name read)",
  deletedParameters:
    "Assist left out each deleted condition and action of a rule. SchemeServe gives no marker for a deleted parameter (Core request R9), so a rule in this bundle can keep one.",
  overLimit: "It is over the size limit, because one unit alone is larger than the limit, or because the question set does not split.",
  // SchemeSettingsService.cs:27-37 gives only the settings that the reader's access group can see. Core marks every
  // setting except AddressLookup for AdmSuperUsers (SchemeSettingsValidator.cs:162-275), and the create gives each new
  // setting AdmSuperUsers (SchemeSetting.cs:14).
  settingsAccess:
    "SchemeServe gives only the scheme settings that the access group of the person who exports can see. SchemeServe marks every scheme setting except AddressLookup for AdmSuperUsers. So an export by an Administrator holds at most one setting, AddressLookup.",
  // OnCoverUserMode: Select_people checks the user list of the scheme, and Only_me checks the user who created the
  // scheme (SchemeServe.QuoteApi/BLL/CaseRecordCreationService.cs:2545-2559). Neither moves.
  onCoverSelectPeople:
    "OnCoverUserMode is Select_people. The list of people who can set a case on cover does not move. On the target, nobody can set a case on cover until someone sets that list again.",
  onCoverOnlyMe: "OnCoverUserMode is Only_me. On the target, only the person who imports, who creates the scheme, can set a case on cover.",
  // Without AllSchemeVisibility, Core uses the users allocated to the scheme (CaseRecordCreationService.cs:2160-2185).
  customVisibility: "CustomSchemeVisibility is on. The users allocated to the scheme do not move. Allocate them again on the target.",
  noSchemeSettings: "This bundle is from before Assist exported the fields and settings of the scheme. It holds none of them.",
  byName: "\"by name\" means that a rule names the item by name, and the bundle has no source id for it. Import must find it on the target by name.",
  // Slice 10 Task 17.
  ratingsUnread: "Assist could not read every rating of the scheme. The bundle can miss a lookup that only a rating names.",
  noRatingLookups: "No rating names a lookup, and the person picked no lookup.",
  // Slice 12 Task 2.
  noRatings: "The bundle holds no rating.",
} as const;

// Slice 10 Task 17: why the export took in a lookup that no unit has to name.
const LOOKUP_FROM_TEXT: Readonly<Record<LookupFrom, string>> = {
  rating: "a rating of the scheme names it",
  "rating-file": "a rating file names it",
  picked: "the person picked it",
};

export const KIND_TEXT: Readonly<Record<BundleKind, string>> = {
  "question-set": "question set",
  rules: "rules",
  endorsements: "endorsements",
  lookups: "lookups",
  templates: "templates",
  ratings: "ratings",
};

export const UNIT_TEXT: Readonly<Record<UnitKind, [string, string]>> = {
  "question-set": ["question-set settings unit", "question-set settings units"],
  page: ["page", "pages"],
  rule: ["rule", "rules"],
  endorsement: ["endorsement", "endorsements"],
  lookup: ["lookup", "lookups"],
  template: ["template", "templates"],
  rating: ["rating", "ratings"],
};

const UNMOVED_LABEL: Readonly<Record<UnitKind, string>> = {
  "question-set": "Question-set settings",
  page: "Page",
  rule: "Rule",
  endorsement: "Endorsement",
  lookup: "Lookup",
  template: "Template",
  rating: "Rating",
};

const ITEM_LABEL: Readonly<Record<UnmovedItem, string>> = {
  "page-trigger": "Page trigger",
  "question-trigger": "Question trigger",
  validator: "Validator",
};

const REFERENCE_TEXT: Readonly<Record<ReferenceKind, string>> = {
  insurer: "Insurer",
  lookup: "Lookup",
  template: "Template",
  endorsement: "Endorsement",
  "risk-group": "Risk group",
  "condition-type": "Condition type",
  "action-type": "Action type",
};

function plural(count: number, [one, many]: readonly [string, string]): string {
  return `${count} ${count === 1 ? one : many}`;
}

// Escape the characters that Markdown or a table reads as syntax, and put each line break as a space.
export function escapeMarkdown(text: string): string {
  return text.replace(/[\r\n]+/g, " ").replace(/[\\`*_[\]<>|#]/g, (found) => `\\${found}`);
}

function idText(id: SourceId): string {
  return escapeMarkdown(String(id));
}

function itemsText(items: readonly CutItem[]): string {
  return items.map(({ name }) => escapeMarkdown(name)).join(", ");
}

// The count of each unit kind, with each unit once by kind and source id, so that the parts of a split lookup count as
// one lookup. The kinds are in the order of their first unit. `parts` gives the part count of each split unit.
export function countUnits(units: readonly UnitKey[]): { counts: Map<UnitKind, number>; parts: Map<string, { sourceId: SourceId; parts: number }> } {
  const counts = new Map<UnitKind, number>();
  const seen = new Set<string>();
  const parts = new Map<string, { sourceId: SourceId; parts: number }>();
  for (const { kind, sourceId, parts: count } of units) {
    const key = JSON.stringify([kind, typeof sourceId, sourceId]);
    if (count !== undefined && !parts.has(key)) parts.set(key, { sourceId, parts: count });
    if (seen.has(key)) continue;
    seen.add(key);
    counts.set(kind, (counts.get(kind) ?? 0) + 1);
  }
  return { counts, parts };
}

// The fields and settings of the scheme (Task 10a): the counts, the secondary category, and each item left out.
function schemeLines({ scheme }: Manifest): string[] {
  const { fields, settings, secondaryCategory, leftOut } = scheme;
  if (fields === undefined && settings === undefined) return [`- ${SUMMARY_TEXT.noSchemeSettings}`];
  const lines = [`- ${plural(fields?.length ?? 0, ["field", "fields"])} and ${plural(settings?.length ?? 0, ["setting", "settings"])} of the scheme.`];
  if (secondaryCategory !== undefined) lines.push(`- Secondary category: source id ${idText(secondaryCategory.sourceId)}.`);
  lines.push(`- ${SUMMARY_TEXT.settingsAccess}`);
  const valueOf = (key: string) => settings?.find((setting) => setting.key === key)?.value;
  const onCover = valueOf("OnCoverUserMode");
  if (onCover === "Select_people") lines.push(`- ${SUMMARY_TEXT.onCoverSelectPeople}`);
  if (onCover === "Only_me") lines.push(`- ${SUMMARY_TEXT.onCoverOnlyMe}`);
  if (valueOf("CustomSchemeVisibility")?.toLowerCase() === "true") lines.push(`- ${SUMMARY_TEXT.customVisibility}`);
  const undefinedKeys = (settings ?? []).map(({ key }) => key).filter(isUndefinedSettingKey);
  if (undefinedKeys.length > 0) lines.push(`- ${SUMMARY_TEXT.undefinedSettings}: ${undefinedKeys.map(escapeMarkdown).join(", ")}.`);
  // The reason is the fixed text of the code, never the text of the manifest.
  for (const { item, name, code } of leftOut ?? []) {
    lines.push(`- ${item === "field" ? "Field" : "Setting"} ${escapeMarkdown(name)}: ${SCHEME_LEFT_OUT_TEXT[code] ?? ""}`);
  }
  return lines;
}

// Slice 12 Task 2: one line for each rating of the bundle. The insurer has its name from the scheme, else its id. The
// risk group has its name from the references, else its id. Risk group 0 is Main. The dates are as the read gave them.
function ratingLines(manifest: Manifest): string[] {
  const ratings: readonly ManifestRating[] = manifest.ratings ?? [];
  if (ratings.length === 0) return [SUMMARY_TEXT.noRatings];
  const insurers = new Map<SourceId, string>([...manifest.scheme.insurers, ...(manifest.scheme.templateInsurers ?? [])].map(({ sourceId, name }) => [sourceId, name]));
  const riskGroups = new Map<SourceId, string>();
  for (const { kind, sourceId, name } of manifest.references) if (kind === "risk-group" && sourceId !== null && name !== "") riskGroups.set(sourceId, name);
  return ratings.map(({ sourceId, insurerId, riskGroupId, recordType, effectiveFromDate, effectiveToDate, tables, rows, expired }) => {
    const insurer = insurers.get(insurerId);
    const riskGroup = riskGroups.get(riskGroupId);
    const group = riskGroupId === 0 ? "Main" : `risk group ${riskGroup === undefined ? idText(riskGroupId) : escapeMarkdown(riskGroup)}`;
    const dates = [
      ...(effectiveFromDate === undefined ? [] : [`from ${escapeMarkdown(effectiveFromDate)}`]),
      ...(effectiveToDate === undefined ? [] : [`to ${escapeMarkdown(effectiveToDate)}`]),
    ];
    const parts = [`insurer ${insurer === undefined || insurer === "" ? idText(insurerId) : escapeMarkdown(insurer)}`, group, escapeMarkdown(recordType), ...(dates.length === 0 ? [] : [dates.join(" ")])];
    const size = `${plural(tables, ["table", "tables"])}, ${plural(rows, ["row", "rows"])}.`;
    return `- Rating ${idText(sourceId)}: ${parts.join(", ")}. ${size}${expired ? " Expired." : ""}`;
  });
}

const BUILT_FROM_TEXT: Readonly<Record<BuiltFileKind, string>> = { acturis: "an Acturis workbook", specification: "a specification" };

// Where the bundle comes from: the source environment of an export, or the file of a built bundle (slice 11 Task 9).
function fromLine({ source, origin }: BundleFrom): string {
  if (origin) {
    const { file, fileKind, builtAt, reference } = origin;
    const from = reference === undefined ? "It has no reference bundle." : `The reference bundle is ${escapeMarkdown(reference.bundleId)}, scheme ${idText(reference.schemeId)}.`;
    return `Built from ${escapeMarkdown(file)}, ${BUILT_FROM_TEXT[fileKind]}, at ${escapeMarkdown(builtAt)}. ${from}`;
  }
  return `Source: ${source.environment}, scheme ${idText(source.schemeId)}, ${source.questionSetVersion} question set, read at ${escapeMarkdown(source.readAt)}.`;
}

// The text of summary.md for the manifest of a bundle.
export function bundleSummary(manifest: Manifest): string {
  const { cut, units, batches, references, unmoved } = manifest;
  const totalBytes = batches.reduce((sum, batch) => sum + batch.bytes, 0);
  const lines: string[] = [
    `# Bundle of ${escapeMarkdown(sourceSchemeName(manifest))}`,
    "",
    fromLine(manifest),
    ...(manifest.origin?.withoutRules ? [NO_RULES_TEXT] : []),
    ...(manifest.origin?.withoutRatings ? [NO_RATINGS_TEXT] : []),
    `Bundle id: ${escapeMarkdown(manifest.bundleId)}.`,
    "",
    SUMMARY_TEXT.names,
    "",
    "## Cut",
    "",
    `- Kinds: ${cut.kinds.map((kind) => KIND_TEXT[kind]).join(", ")}.`,
    cut.riskGroups.length === 0 ? "- Risk groups: all." : `- Risk groups: ${itemsText(cut.riskGroups)}. ${SUMMARY_TEXT.mainAlways}`,
    cut.insurers.length === 0 ? "- Insurers: all." : `- Insurers: ${itemsText(cut.insurers)}. Every rule under any insurer also goes.`,
    "",
    "## Scheme",
    "",
    ...schemeLines(manifest),
    "",
    "## Counts",
    "",
    `- ${plural(units.length, ["unit", "units"])} in ${plural(batches.length, ["batch", "batches"])}. The batch files have a total size of ${totalBytes} bytes. The size does not include manifest.json.`,
  ];

  const { counts, parts } = countUnits(units);
  if (counts.size > 0) lines.push(`- ${[...counts].map(([kind, count]) => plural(count, UNIT_TEXT[kind])).join(", ")}.`);
  for (const { sourceId, parts: count } of parts.values()) lines.push(`- Lookup ${idText(sourceId)} is in ${plural(count, ["part", "parts"])}.`);
  for (const { sourceId, lookup } of references) {
    if (lookup !== undefined && sourceId !== null) lines.push(`- Lookup ${idText(sourceId)} is a reference only. It had ${lookup.rowCount} rows at export.`);
  }
  // The count of each historic group that the bundle left out. Each item has one reason (historic.ts).
  for (const signal of HISTORIC_SIGNALS) {
    const count = unmoved.filter((item) => item.reason === HISTORIC_TEXT[signal]).length;
    if (count > 0) lines.push(`- ${plural(count, ["item", "items"])} left out. ${HISTORIC_TEXT[signal]}`);
  }
  const { limits } = manifest;
  if (limits) {
    lines.push(
      `- Batch limits: ${plural(limits.maxRules, ["rule", "rules"])} and ${limits.maxBytes} bytes in a batch, and ${limits.maxLookupRows} rows in a part of a lookup.`,
    );
  }
  for (const batch of batches) {
    const depends = batch.dependsOn.length === 0 ? "It depends on no other batch." : `It depends on ${batch.dependsOn.map(escapeMarkdown).join(", ")}.`;
    const over = limits && batchOverLimit(batch, limits) ? ` ${SUMMARY_TEXT.overLimit}` : "";
    lines.push(`- ${escapeMarkdown(batch.file)}: ${plural(batch.unitCount, ["unit", "units"])}, ${batch.bytes} bytes. ${depends}${over}`);
  }

  // No scheme gave the rules of a built bundle, so none of them can hold a deleted parameter.
  if (cut.kinds.includes("rules") && !manifest.origin) lines.push("", SUMMARY_TEXT.deletedParameters);

  lines.push("", "## References", "");
  if (references.some((reference) => reference.byName === true)) lines.push(SUMMARY_TEXT.byName, "");
  if (references.length === 0) lines.push(SUMMARY_TEXT.noReferences);
  else {
    lines.push("| Kind | Source id | Name | In the bundle |", "|---|---|---|---|");
    for (const { kind, sourceId, name, held } of references) {
      const id = sourceId === null ? "by name" : idText(sourceId);
      lines.push(`| ${REFERENCE_TEXT[kind]} | ${id} | ${name === "" ? SUMMARY_TEXT.noName : escapeMarkdown(name)} | ${held ? "Yes" : "No"} |`);
    }
    // The reasons follow the table, so that the table keeps four columns.
    const reasons = references.filter((reference) => reference.reason !== undefined);
    if (reasons.length > 0) lines.push("", "Reasons:", "");
    for (const { kind, sourceId, name, reason } of reasons) {
      const id = sourceId === null ? "" : ` ${idText(sourceId)}`;
      lines.push(`- ${REFERENCE_TEXT[kind]}${id} (${name === "" ? SUMMARY_TEXT.noName : escapeMarkdown(name)}): ${reason}`);
    }
  }

  // Slice 10 Task 17: the lookups from the ratings and the picks.
  const { lookupSources } = manifest;
  if (lookupSources !== undefined) {
    lines.push("", "## Lookups from ratings and picks", "");
    if (lookupSources.ratings === "unread") lines.push(SUMMARY_TEXT.ratingsUnread, "");
    if (lookupSources.lookups.length === 0) lines.push(SUMMARY_TEXT.noRatingLookups);
    for (const { sourceId, from } of lookupSources.lookups) {
      const name = references.find((reference) => reference.kind === "lookup" && reference.sourceId === sourceId)?.name ?? "";
      const why = from.map((item) => LOOKUP_FROM_TEXT[item]).join(", and ");
      lines.push(`- Lookup ${idText(sourceId)} (${name === "" ? SUMMARY_TEXT.noName : escapeMarkdown(name)}): ${why}.`);
    }
  }

  if (cut.kinds.includes("ratings") || (manifest.ratings ?? []).length > 0) lines.push("", "## Ratings", "", ...ratingLines(manifest));

  lines.push("", "## Not moved", "");
  if (unmoved.length === 0) lines.push(SUMMARY_TEXT.noUnmoved);
  for (const { kind, sourceId, item, name, reason } of unmoved) {
    const named = name === undefined ? "" : ` (${escapeMarkdown(name)})`;
    const unit = `${UNMOVED_LABEL[kind]} ${idText(sourceId)}`;
    const label = item === undefined ? unit : `${ITEM_LABEL[item]} of ${unit.charAt(0).toLowerCase()}${unit.slice(1)}`;
    lines.push(`- ${label}${named}: ${reason}`);
  }
  return `${lines.join("\n")}\n`;
}
