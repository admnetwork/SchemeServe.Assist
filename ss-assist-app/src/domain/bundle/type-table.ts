import type { EnvironmentName } from "../environments";
import type { IdKind } from "./types";

// The condition and action types of each environment, for the mapping review. Plan:
// docs/specs/doing/slice-7-scheme-export-import-plan.md, Task 7, and "Id switching, for every task".
// A rule names its condition and action types by id. The ids point at [dbo].[MethodWrappers], and can differ for each
// environment. Core has no route that lists the types (docs/core-contract-questions.md, question 22). So the table of
// an environment comes from a read-only query that Nic runs, and is committed here as configuration.
// A type has Type 0 (condition) or 1 (action) in the table.

export type TypeKind = "condition-type" | "action-type";

export type TargetType = { id: number; name: string; kind: TypeKind };

// [MethodWrapperId, Name, Type] of [dbo].[MethodWrappers] on dev. Source: query B that Nic ran on dev on 2026-11-25,
// 69 rows (inputs/core-contract-queries-2026-11-25.json, results.B). Ids, names, and types only.
const DEV_ROWS: readonly (readonly [number, string, 0 | 1])[] = [
  [1, "Get Cover", 0],
  [2, "Get Postcode", 0],
  [4, "Get Answer", 0],
  [5, "Get Claims Loss Ratio", 0],
  [12, "Get Result", 0],
  [13, "Get Result Percent", 0],
  [14, "Get Cover Percent", 0],
  [15, "Add Results", 0],
  [16, "Get Table Column", 0],
  [17, "Get Answer Lookup", 0],
  [21, "Risk Group Net", 0],
  [22, "Years Since", 0],
  [24, "Add Answers", 0],
  [25, "Count Convictions", 0],
  [26, "Table Column Total", 0],
  [27, "Table Row Count", 0],
  [29, "Risk Group Cover", 0],
  [30, "Get Answer Postcode Lookup", 0],
  [31, "Table Row Lookup", 0],
  [33, "Always Run", 0],
  [34, "Months Between", 0],
  [35, "Days Between", 0],
  [37, "Postcode Area Lookup", 0],
  [38, "Postcode Full Lookup", 0],
  [39, "Agent", 0],
  [40, "Sales Type", 0],
  [41, "Site Url", 0],
  [43, "Get Cover (full term)", 0],
  [48, "Client Status", 0],
  [52, "Formula", 0],
  [53, "Get Multipage", 0],
  [54, "Get Multipage Child (by name)", 0],
  [55, "Get Table Column (by name)", 0],
  [64, "Has Tag", 0],
  [73, "Count Existing", 0],
  [3, "Include Endorsement", 1],
  [6, "Refer", 1],
  [7, "Set Rate", 1],
  [8, "Set Fee", 1],
  [9, "Set Risk Group Commission", 1],
  [10, "Send Email", 1],
  [11, "Set Excess", 1],
  [18, "Set Minimum Net Premium", 1],
  [19, "Set Risk Group Minimum Net Premium", 1],
  [20, "Add To Excess", 1],
  [23, "Generate Document", 1],
  [28, "Set Non Std Cover", 1],
  [32, "Decline", 1],
  [36, "Set Cover", 1],
  [42, "Set Answer", 1],
  [44, "Generate document and send to client", 1],
  [45, "Generate document and send to client and agent", 1],
  [46, "Send SMS", 1],
  [47, "Send Welcome Email (username and password)", 1],
  [56, "Set Answer from Lookup Next and Delete", 1],
  [58, "Set Case Reference from Lookup Next and Delete", 1],
  [59, "Set Free Trial", 1],
  [60, "Send Email (Even if Referred)", 1],
  [61, "Send Http Post", 1],
  [62, "Send Email Template (Even if Referred)", 1],
  [63, "Send Email Template", 1],
  [65, "Generate document and send to agent", 1],
  [66, "Set Import Ref", 1],
  [67, "Add Client Tag", 1],
  [68, "Add Policy Tag", 1],
  [69, "Add Agent Tag", 1],
  [70, "Remove Endorsement", 1],
  [71, "API Request", 1],
  [72, "Set Risk Group Insurer Commission", 1],
];

export const DEV_TYPE_TABLE: readonly TargetType[] = DEV_ROWS.map(([id, name, type]) => ({ id, name, kind: type === 0 ? "condition-type" : "action-type" }));

// The types that SchemeServe renamed from Group to Tag. The id and the parameter names are the same on both sides:
// "Has Group" and "Has Tag" both take TypeToCheck and GroupToCheckFor, and each action takes GroupName. Core lists
// HasGroup and HasTag with one description (RatingsApi/BLL/DraftRatingsService.cs:286-287). The old names are in
// docs/schemeserve-rules/02-SchemeServe-Build-Configuration-Standards-v23.md, "Rule Condition Type IDs" and "Rule Action
// Type IDs". An environment can have either name.
const RENAMED_TYPES: readonly [kind: TargetType["kind"], id: number, names: readonly [string, string]][] = [
  ["condition-type", 64, ["Has Group", "Has Tag"]],
  ["action-type", 67, ["Add Client Group", "Add Client Tag"]],
  ["action-type", 68, ["Add Policy Group", "Add Policy Tag"]],
  ["action-type", 69, ["Add Agent Group", "Add Agent Tag"]],
];

// True when the two names are the old and the new name of the type.
export function renamedType(kind: IdKind, id: number, a: string, b: string): boolean {
  return RENAMED_TYPES.some(([ofKind, ofId, names]) => ofKind === kind && ofId === id && a !== b && names.includes(a) && names.includes(b));
}

// The type table of an environment, or undefined when Assist does not know it yet. Only dev is known.
export function typeTableOf(environment: EnvironmentName): readonly TargetType[] | undefined {
  return environment === "dev" ? DEV_TYPE_TABLE : undefined;
}
