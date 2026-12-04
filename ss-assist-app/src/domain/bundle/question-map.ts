import { QUESTION_PARAMETER, testedQuestionNames } from "./target-scheme";

// The question-name mapping of an import into an existing scheme, slice 10 Task 5. Plan:
// docs/specs/doing/slice-10-copy-gaps-plan.md, Task 5. Spec: docs/specs/doing/slice-10-copy-gaps.md, Part A,
// "Question names".
// A question name is text, not an id. Code checks the names that a kept rule tests against the published set of the
// target scheme (Nic, 2026-12-03). The person maps each missing name to a question of the published set, or leaves out
// the rules that test it. Code suggests only an exact name, then a case or whitespace variant, never by label or by
// model. The rewrite changes a mapped name only in the parameters that the question reader names (testedQuestionNames,
// target-scheme.ts). A mapped name in any other text parameter stays, with a warning that names the parameter.
// Pure functions. No request, no model.

// Source name to target name. Each target is a question of the published set.
export type QuestionTargets = Readonly<Record<string, string>>;

export type QuestionNameRow = {
  // The name that the rules test, from the bundle.
  name: string;
  // The kept rules that test it, by plan unit key.
  rules: { key: string; label: string }[];
  // Questions of the published set: an exact name first, then a case or whitespace variant.
  suggestions: string[];
  // The question of the published set that the person chose.
  target?: string;
  // Slice 10 Task 16: the choice that the import map saved in an earlier run, for this target scheme. `usable` is false
  // when the published set does not have the target name. The plan then does not use it.
  earlier?: { target: string; usable: boolean };
};

// A tested name that is in one of the saved and published sets of the target and not in the other.
export type SetDifference = { name: string; in: "published" | "saved"; rules: string[] };

export type OtherTextUse = { parameter: string; name: string };

// Fixed text from code. Names come from the bundle and the target read.
export const QUESTION_MAP_TEXT = {
  title: "Question names",
  lead: (schemeId: number) =>
    `Each name below is tested by a rule of the bundle, and the published question set of scheme ${schemeId} has no question of that name. Map each name to a question of the published set, or leave out the rules that test it. Assist changes a mapped name only in the QuestionName parameters of the rule.`,
  choose: (name: string) => `Question for ${name}`,
  none: "Not mapped",
  suggested: "Same name, other case or spacing",
  all: "Published question set",
  leaveOut: (name: string) => `Leave out the rules that test ${name}`,
  notMapped: "Not mapped. The rules that test this name block Confirm.",
  mapped: (target: string) => `Mapped to ${target}.`,
  savedUsed: (target: string) => `An earlier run saved ${target} as the choice. You can change it.`,
  savedReplaced: (target: string) => `An earlier run saved ${target} as the choice. The next run replaces it with your choice.`,
  savedCleared: (target: string) => `An earlier run saved ${target} as the choice. You set the name to Not mapped.`,
  savedGone: (target: string, schemeId: number) =>
    `An earlier run saved ${target} as the choice. The published question set of scheme ${schemeId} has no question of that name, so Assist does not use it. Choose again.`,
  testedBy: (labels: readonly string[]) => `Tested by ${labels.join(", ")}.`,
  renamed: (name: string, target: string, rules: readonly string[]) => `Question ${name} becomes ${target} in ${rules.join(", ")}.`,
  setDiffers: (name: string, where: "published" | "saved", rules: readonly string[]) =>
    `Question ${name} is in the ${where} question set of the target scheme and not in the ${where === "published" ? "saved" : "published"} set. Assist checks the names against the published set. Tested by ${rules.join(", ")}.`,
  otherText: (label: string, parameter: string, name: string) =>
    `${label} holds the mapped name ${name} in parameter ${parameter}. Assist changes a mapped name only in the QuestionName parameters, so this parameter keeps ${name}. Check the rule after import.`,
} as const;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function own(targets: QuestionTargets, name: string): string | undefined {
  return Object.hasOwn(targets, name) ? targets[name] : undefined;
}

// A name with no case and no whitespace, to find a variant.
function folded(name: string): string {
  return name.toLowerCase().replace(/\s+/g, "");
}

// The questions of the published set that code suggests for a name: the exact name first, then each case or
// whitespace variant, in the order of the set.
export function questionSuggestions(name: string, published: readonly string[] | null): string[] {
  if (!published) return [];
  const exact = published.filter((item) => item === name);
  const key = folded(name);
  const variants = published.filter((item) => item !== name && folded(item) === key);
  return [...new Set([...exact, ...variants])];
}

// The choices of the person that the import can use: the source name is not in the published set, and the target is.
export function questionTargetsOf(chosen: QuestionTargets | undefined, published: readonly string[] | null): Record<string, string> {
  if (!chosen || !published) return {};
  const names = new Set(published);
  return Object.fromEntries(Object.entries(chosen).filter(([source, target]) => !names.has(source) && names.has(target)));
}

// Each parameter list of the conditions and the actions of a rule body.
function parameterLists(body: unknown): unknown[][] {
  if (!isObject(body)) return [];
  const lists: unknown[][] = [];
  for (const parts of [body.conditions, body.actions]) {
    if (!Array.isArray(parts)) continue;
    for (const part of parts) if (isObject(part) && Array.isArray(part.parameters)) lists.push(part.parameters);
  }
  return lists;
}

function isQuestionParameter(parameter: Record<string, unknown>): boolean {
  return typeof parameter.name === "string" && QUESTION_PARAMETER.test(parameter.name);
}

// The body with each mapped name changed in the QuestionName parameters only. The body of the bundle does not change:
// the result is a copy along each changed path. With no mapped name in the body, the body itself.
export function rewriteQuestionNames<T>(body: T, targets: QuestionTargets): T {
  if (!isObject(body) || Object.keys(targets).length === 0) return body;
  let changed = false;
  const parts = (list: unknown): unknown =>
    Array.isArray(list)
      ? list.map((part) => {
          if (!isObject(part) || !Array.isArray(part.parameters)) return part;
          const parameters = part.parameters.map((parameter) => {
            if (!isObject(parameter) || !isQuestionParameter(parameter) || typeof parameter.value !== "string") return parameter;
            const target = own(targets, parameter.value);
            if (target === undefined) return parameter;
            changed = true;
            return { ...parameter, value: target };
          });
          return { ...part, parameters };
        })
      : list;
  const next = { ...body, ...("conditions" in body ? { conditions: parts(body.conditions) } : {}), ...("actions" in body ? { actions: parts(body.actions) } : {}) };
  return changed ? (next as T) : body;
}

function escaped(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// Each text parameter outside the QuestionName parameters that holds a mapped source name as a whole word.
export function otherTextUses(body: unknown, targets: QuestionTargets): OtherTextUse[] {
  const names = Object.keys(targets);
  if (names.length === 0) return [];
  const patterns = names.map((name) => ({ name, pattern: new RegExp(`(^|[^\\p{L}\\p{N}_])${escaped(name)}($|[^\\p{L}\\p{N}_])`, "u") }));
  const uses: OtherTextUse[] = [];
  for (const list of parameterLists(body)) {
    for (const parameter of list) {
      if (!isObject(parameter) || isQuestionParameter(parameter) || typeof parameter.name !== "string" || typeof parameter.value !== "string") continue;
      for (const { name, pattern } of patterns) if (pattern.test(parameter.value)) uses.push({ parameter: parameter.name, name });
    }
  }
  return uses;
}

export type QuestionReviewInput = {
  // The kept rules, with the plan unit key, the label, and the body of the bundle.
  rules: readonly { key: string; label: string; body: unknown }[];
  published: readonly string[] | null;
  saved: readonly string[] | null;
  // The usable choices of the person (questionTargetsOf).
  targets: QuestionTargets;
  // Slice 10 Task 16: the choices that the import map saved for the target scheme (question-name-choices.ts).
  earlier?: QuestionTargets;
};

export type QuestionReview = {
  rows: QuestionNameRow[];
  differences: SetDifference[];
  otherText: (OtherTextUse & { key: string; label: string })[];
};

// The review of the question names of the kept rules:
// - rows: each tested name that the published set does not have, with its rules, the suggestions, and the choice.
// - differences: each name that a rule tests after the mapping, in one of the saved and published sets and not in the
//   other. Only when Assist read both sets.
// - otherText: each other text parameter that holds a mapped source name.
export function questionReview({ rules, published, saved, targets, earlier = {} }: QuestionReviewInput): QuestionReview {
  const inPublished = new Set(published ?? []);
  const inSaved = saved ? new Set(saved) : undefined;
  const rows = new Map<string, QuestionNameRow>();
  const differences = new Map<string, SetDifference>();
  const otherText: QuestionReview["otherText"] = [];
  for (const { key, label, body } of rules) {
    for (const name of testedQuestionNames(body)) {
      const target = own(targets, name);
      if (!inPublished.has(name)) {
        const before = own(earlier, name);
        const row = rows.get(name) ?? {
          name,
          rules: [],
          suggestions: questionSuggestions(name, published),
          ...(target !== undefined ? { target } : {}),
          ...(before !== undefined ? { earlier: { target: before, usable: inPublished.has(before) } } : {}),
        };
        row.rules.push({ key, label });
        rows.set(name, row);
      }
      const tested = target ?? name;
      if (!inSaved || inPublished.has(tested) === inSaved.has(tested)) continue;
      const difference = differences.get(tested) ?? { name: tested, in: inPublished.has(tested) ? "published" : "saved", rules: [] };
      if (!difference.rules.includes(label)) difference.rules.push(label);
      differences.set(tested, difference);
    }
    for (const use of otherTextUses(body, targets)) otherText.push({ key, label, ...use });
  }
  return { rows: [...rows.values()], differences: [...differences.values()], otherText };
}

// The edits with the person's choice for a name. Undefined sets the choice to "Not mapped": an empty target, so that a
// choice that the import map saved does not apply (slice 10 Task 16). The plan uses no empty target.
export function withQuestionName<T extends { questionNames?: QuestionTargets }>(edits: T, name: string, target: string | undefined): T {
  const next = Object.fromEntries(Object.entries(edits.questionNames ?? {}).filter(([source]) => source !== name));
  next[name] = target ?? "";
  return { ...edits, questionNames: next };
}
