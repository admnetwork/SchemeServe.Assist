import { and } from "../../domain/bundle/import-plan";
import { saysBuilt, splitLookups, type LoadRefusal } from "../../domain/bundle/read";
import { UNIT_TEXT } from "../../domain/bundle/summary";
import { BUNDLE_FORMAT, MANIFEST_FILE, type BundleProblem, type SourceId, type UnitKey } from "../../domain/bundle/types";
import type { ImportChecked } from "./useImport";

// Why Assist cannot use the files of a load, and what the person can do. The words of slice 7 Task 6.

export const REFUSAL_TEXT: Readonly<Record<LoadRefusal, string>> = {
  none: "Choose at least one file.",
  kind: "Assist reads a zip, or JSON files with an optional summary.md. Load the files of one export.",
  "zip-with-others": "Load one zip alone, or the JSON files with no zip.",
  "same-name": "Two files have the same name. Load the files of one export only.",
  "bad-zip": "Assist could not open the zip. Download the bundle again.",
  unreadable: "The browser could not read a file. Try again.",
  "rating-files": "These are rating files, not a scheme bundle. Upload each one in the admin site of the environment, and not here. rating-files.csv lists each file and its place.",
  "rating-files-with-others": "rating-files.csv is the list of the rating files, and it is not part of a scheme bundle. Load the zip of the bundle alone. Upload each rating file in the admin site of the environment.",
  "too-large": "This zip is too large. Load the JSON files of the export.",
};

// The words of a problem for an export and for a built bundle (slice 11 Task 15). A built bundle has no scheme to export
// again. The person builds it again from the source file.
type Origin = { again: string; newVersion: string; made: string; one: string };

const EXPORTED: Origin = { again: "Export the scheme again.", newVersion: "Export the scheme again with this version of Assist.", made: "the export", one: "one export" };

const BUILT: Origin = { again: "Build the bundle again from the source file.", newVersion: "Build the bundle again from the source file with this version of Assist.", made: "the build", one: "one build" };

function unitText(unit: UnitKey): string {
  const [one] = UNIT_TEXT[unit.kind];
  const part = unit.part === undefined ? "" : `, part ${unit.part + 1}${unit.parts === undefined ? "" : ` of ${unit.parts}`}`;
  return `${one.charAt(0).toUpperCase()}${one.slice(1)} ${String(unit.sourceId)}${part}`;
}

export function lookupText({ sourceId, name }: { sourceId: SourceId; name: string | undefined }): string {
  return name === undefined || name === "" ? `Lookup ${String(sourceId)}` : `Lookup ${name} (source id ${String(sourceId)})`;
}

function versionText(format: ImportChecked["format"], { again, newVersion }: Origin): string {
  if (!format || format.name !== BUNDLE_FORMAT.name) {
    return `The manifest does not name the format of an Assist bundle. This Assist reads ${BUNDLE_FORMAT.name}, version ${BUNDLE_FORMAT.version}. ${again}`;
  }
  const stated = typeof format.version === "number" || typeof format.version === "string" ? String(format.version) : "none";
  return `The manifest says format version ${stated}. This Assist reads version ${BUNDLE_FORMAT.version}. ${newVersion}`;
}

// One problem as the panel shows it: a title, the file it names, and what to do.
export type ProblemView = { title: string; file?: string; detail: string };

export function problemView(problem: BundleProblem, checked: Pick<ImportChecked, "files" | "check" | "format">): ProblemView {
  const { manifest } = checked.check;
  const from = manifest?.origin || saysBuilt(checked.files) ? BUILT : EXPORTED;
  const { again, made, one } = from;
  switch (problem.kind) {
    case "missing-file": {
      if (problem.file === MANIFEST_FILE) {
        return { title: "A file is missing", file: problem.file, detail: `Load ${MANIFEST_FILE} with the batch files. Assist checks every file against it.` };
      }
      // Each split lookup that has a part in the missing batch.
      const split = manifest ? splitLookups(manifest).filter((group) => group.batches.includes(problem.file)) : [];
      if (split.length > 0) {
        const groups = split.map((group) => `${lookupText(group)} is in ${group.parts} parts, in ${group.batches.join(", ")}.`);
        return {
          title: "A split lookup is not complete",
          file: problem.file,
          detail: `${groups.join(" ")} ${problem.file} is not loaded. All parts of a split lookup must load in the same import.`,
        };
      }
      return { title: "A file is missing", file: problem.file, detail: "The manifest lists this batch and it was not loaded. Load it with the others." };
    }
    case "changed-hash":
      return {
        title: "A file has changed",
        file: problem.file,
        detail: `Its hash is not the hash in the manifest. The file is not the file that ${made} made. Download the bundle again.`,
      };
    case "size-mismatch":
      return {
        title: "A file has a different size",
        file: problem.file,
        detail: `Its size is not the size in the manifest. The manifest is not the manifest that ${made} made. Download the bundle again.`,
      };
    case "unknown-format":
      return { title: "Unknown format version", file: MANIFEST_FILE, detail: versionText(checked.format, from) };
    case "malformed-manifest":
      return { title: "Assist cannot read the manifest", file: MANIFEST_FILE, detail: `The file is not a manifest that this Assist can read. ${again}` };
    case "duplicate-file":
      return { title: "The manifest lists a file two times", file: problem.file, detail: `The manifest lists this file name more than one time. ${again}` };
    case "malformed-batch":
      return { title: "Assist cannot read a batch file", file: problem.file, detail: `The file is not a batch file of this bundle format. ${again}` };
    case "other-bundle":
      return { title: "A file is from another bundle", file: problem.file, detail: `Its bundle id is not the id in the manifest. Load the files of ${one} only.` };
    case "unknown-dependency":
      return { title: "A batch needs an unknown file", file: problem.file, detail: `It depends on ${problem.dependsOn}, which the manifest does not list. ${again}` };
    case "dependency-order":
      return { title: "The batch order is not correct", file: problem.file, detail: `It depends on ${problem.dependsOn}, which is not an earlier batch. ${again}` };
    case "unit-without-batch":
      return { title: "A unit has no batch", detail: `The manifest lists ${unitText(problem.unit)}, and no loaded batch file holds it. ${again}` };
    case "unit-in-two-batches":
      return { title: "A unit is in two batches", detail: `${unitText(problem.unit)} is in ${problem.batches.join(", ")}. ${again}` };
    case "unlisted-unit":
      return { title: "A batch holds a unit that the manifest does not list", file: problem.file, detail: `${unitText(problem.unit)}. ${again}` };
    case "slot-mismatch":
      return {
        title: "An id in a record does not match its slot",
        file: problem.file,
        detail: `${unitText(problem.unit)}, at ${problem.path}. Import cannot replace the id safely. ${again}`,
      };
    case "slot-overlap":
      return { title: "Two id slots overlap", file: problem.file, detail: `${unitText(problem.unit)}, at ${problem.path}. ${again}` };
    case "unit-parts":
      return {
        title: "The parts of a unit do not match",
        detail: `${unitText(problem.unit)}. The parts must be 0 to n - 1, each one time, with one part count. ${again}`,
      };
    case "batch-mismatch":
      return { title: "A batch does not match the manifest", file: problem.file, detail: `Its unit count or its kinds are not those of the manifest. ${again}` };
    case "earlier-batch-missing": {
      const single = problem.missing.length === 1;
      return {
        title: "An earlier batch is missing",
        file: problem.file,
        detail: `${problem.file} needs ${and(problem.missing)}. ${single ? "It is" : "They are"} not loaded, and the import map in this browser does not record ${single ? "it" : "them"} as done. Load the missing batch files with it, or load the import map file of the earlier run.`,
      };
    }
  }
}
