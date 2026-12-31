import type { Question, QuestionSet, RiskGroup, RiskGroupModifier, TableCharge, TableDiscount } from "../../question-set/types";
import { assumedText } from "./choice";
import { nameWords } from "./item-id";
import type { RatingItem, RatingSpec } from "./items";
import { isUplift } from "./quote-types";
import { ratedQuestions, type RatedQuestion } from "./questions";
import { RATING_SETTINGS, type RatingSettings } from "./settings";

// The risk groups, the charges, and the loadings that the rating of a built set needs, slice 12 Part B Task 16. QS is
// SchemeServe.QuestionSetsApi.
//
// Core makes the risk group records at Publish, by name (QS/DAL/QuestionSetsData.cs:478-493), so a built set has no ids.
// The rating needs ids for its Commission names. So Assist makes up a source id for each group and for the insurer. The
// bundle holds each one in a slot, and the import maps it to the target id after Publish
// (src/jobs/import/import-steps-built-ratings.test.ts).

// The import warns about each number of a rating that equals a source risk group id. So these ids are not likely to be a
// sum or a rate. They are below 2^31, because the plan uses the numbers above it as placeholders.
export const FIRST_GROUP_ID = 900_000_001;
export const SOURCE_INSURER_ID = 900_000_101;

// Endorsement.SetMinimumNetPremium of the engine finds the loading of the policy minimum by this name.
export const MINIMUM_LOAD = { text: "AutoLoad_Total", formName: "AutoLoad_Total_Main" };
const COLOURS = ["#4234AB", "#3936AB", "#9A7BEA", "#8AA6B8", "#B7C9D6", "#C7B8F5", "#A9DDD7"];

// charge: the name of the premium. For a cover with a fixed price (isFixed), or with a sum insured of the policy, it is a question of the
// policy (F31, F33).
export type PreparedGroup = { cover: string; id: number; name: string; charge: string; isFixed?: true };
// name: the name that a rating uses. A loading of a property is on each property, and one of the policy is on the group.
// isAmount: the rating sets the loading as an amount, because the loadings add. on: the amount is a part of the charge with these loadings.
export type PreparedLoad = { item: string; cover: string; name: string; level: "property" | "policy"; isAmount: boolean; on?: string[] };
export type PreparedSet = { set: QuestionSet; insurerId: number; groups: PreparedGroup[]; loads: PreparedLoad[]; mainId: number };
export type PrepareResult = { ok: true; prepared: PreparedSet } | { ok: false; reason: string };

export function loadingCovers(item: RatingItem, spec: RatingSpec, settings: RatingSettings): string[] {
  const wanted = item.covers ?? (item.theftExposedOnly ? settings.theftExposedCovers : settings.loadingCovers);
  return spec.covers.filter(({ name, sumInsured }) => (wanted === "all" ? sumInsured !== undefined : wanted.includes(name))).map(({ name }) => name);
}

export function hasPropertyFactor(item: RatingItem, questions: ReadonlyMap<string, RatedQuestion>): boolean {
  return item.factors.some(({ question }) => questions.get(question)?.table !== undefined);
}

// "flat-roof" gives "FlatRoof". A name has no "_", because the engine splits the name of a column at the first "_"
// (RateTableRowAction.SetAnswerProperty).
const pascal = (text: string) => (text.match(/[A-Za-z0-9]+/g) ?? []).map((word) => word[0].toUpperCase() + word.slice(1)).join("");

// The page that SchemeServe adds to each question set for its totals. No client sees it. Assist puts each fixed premium there (F31).
const CALCULATION_PAGE = "PageCalculation";

// A fixed premium: a question that only the rating sets.
const premiumRow = (formName: string, text: string, riskGroup: string | null): Question => ({
  cancellationCalculation: "ProRata",
  controlType: "Money",
  formName,
  group: "Calculation",
  isCoverage: false,
  readOnly: false,
  required: false,
  resetIfHidden: false,
  riskGroup,
  showOnFirstPremiumQuote: true,
  showOnMtaQuote: true,
  showOnRenewalQuote: true,
  text,
  uploadTypes: "",
  terms: [],
  charges: [],
  modifiers: [],
  columns: [],
  options: [],
});

// Each name of the set, in lower case, because Core compares the names with no case.
function takenNames(set: QuestionSet): Set<string> {
  const names = set.questionPages.flatMap(({ questions }) =>
    questions.flatMap((question) => [question.formName, ...[...question.columns, ...question.charges, ...question.modifiers].map(({ formName }) => `${question.formName}_${formName}`)]),
  );
  return new Set([...names, ...set.riskGroups.flatMap(({ modifiers }) => modifiers.map(({ formName }) => formName))].map((name) => String(name).toLowerCase()));
}

export function prepareSet(source: QuestionSet, spec: RatingSpec, settings: RatingSettings = RATING_SETTINGS): PrepareResult {
  const set = structuredClone(source);
  if (spec.items.length === 0) return { ok: true, prepared: { set, insurerId: 0, groups: [], loads: [], mainId: 0 } };
  const questions = ratedQuestions(set);
  const main = set.riskGroups.find(({ name }) => name === "Main");
  if (main === undefined) return { ok: false, reason: "The question set has no risk group Main." };
  const taken = takenNames(set);
  // The first free name of name, name2, name3. full gives the name that the rating uses.
  const free = (full: (n: string) => string): string => {
    let n = 1;
    while (taken.has(full(n === 1 ? "" : String(n)).toLowerCase())) n += 1;
    taken.add(full(n === 1 ? "" : String(n)).toLowerCase());
    return n === 1 ? "" : String(n);
  };
  const usedIds = new Set(set.riskGroups.map(({ id }) => id));
  const withId = (group: RiskGroup): RiskGroup & { id: number } => {
    if (group.id === undefined || group.id <= 0) {
      let id = FIRST_GROUP_ID;
      while (usedIds.has(id)) id += 1;
      group.id = id;
      usedIds.add(id);
    }
    return group as RiskGroup & { id: number };
  };

  const mainId = withId(main).id;
  if (main.defaultInsurer <= 0) main.defaultInsurer = SOURCE_INSURER_ID;
  const insurerId = main.defaultInsurer;

  const tableOf = (name: string) => set.questionPages.flatMap((page) => page.questions).find(({ formName }) => formName === name);
  const groups: PreparedGroup[] = [];
  const tables = new Map<string, string>();
  for (const cover of spec.covers) {
    const table = cover.sumInsured === undefined ? undefined : questions.get(cover.sumInsured)?.table;
    const holder = table === undefined ? undefined : tableOf(table);
    const page = set.questionPages.find(({ questionPageId }) => questionPageId === CALCULATION_PAGE);
    if (cover.sumInsured !== undefined && questions.get(cover.sumInsured)?.controlType !== "Money") return { ok: false, reason: `${cover.sumInsured} is not a money question, so Assist cannot add a charge for ${cover.name}.` };
    if (table === undefined && page === undefined) return { ok: false, reason: `The question set has no page ${CALCULATION_PAGE}, so Assist cannot add the premium of ${cover.name}.` };
    let group = set.riskGroups.find(({ name }) => name?.toLowerCase() === cover.name.toLowerCase());
    if (group === undefined) {
      const position = Math.max(...set.riskGroups.map((other) => other.position)) + 1;
      group = { name: cover.name, position, colour: COLOURS[(position - 1) % COLOURS.length], defaultInsurer: insurerId, reportName: cover.name, isAddOn: false, reportName_Active: false, reportName_AsTotal: false, modifiers: [] };
      set.riskGroups.push(group);
    }
    if (group.defaultInsurer <= 0) group.defaultInsurer = insurerId;
    if (table === undefined || holder === undefined) {
      const base = `${pascal(cover.name)}Calc`;
      const charge = `${base}${free((n) => `${base}${n}`)}`;
      // An underwriter sees the text on the case, so it has the limit that the rating assumes.
      const assumed = spec.items.filter(({ target }) => target.kind === "cover" && target.cover === cover.name).flatMap((item) => assumedText(item) ?? []);
      page?.questions.push(premiumRow(charge, [`${cover.name} premium`, ...assumed].join(", "), group.name));
      groups.push({ cover: cover.name, id: withId(group).id, name: group.name ?? cover.name, charge, ...(cover.sumInsured === undefined ? { isFixed: true as const } : {}) });
      continue;
    }
    tables.set(cover.name, table);
    const base = `${pascal(cover.name)}SICalc`;
    const formName = `${base}${free((n) => `${table}_${base}${n}`)}`;
    const charge: TableCharge = { coverSourceColumnName: "setInRatingFile", rateOrFixedAmount: "Rate", defaultValue: 0, cancellationAction: "ProRata", riskGroup: group.name, name: `${cover.name} SI`, formName };
    holder.charges.push(charge);
    groups.push({ cover: cover.name, id: withId(group).id, name: group.name ?? cover.name, charge: `${table}_${formName}` });
  }

  const loads: PreparedLoad[] = [];
  const loadings = spec.items.filter(({ basis }) => basis === "loading");
  const isOnBase = ({ share }: RatingItem) => share !== undefined && (share.on ?? settings.shareOn) === "base";
  // Two percentages of the premium of one cover: one is not on the other. A rate would be on the running total, so each one is an amount.
  const isBeside = (item: RatingItem, cover: string) => item.share !== undefined && !isOnBase(item) && loadings.some((other) => other !== item && other.share !== undefined && !isOnBase(other) && loadingCovers(other, spec, settings).includes(cover));
  // A percentage on the base premium is an amount, and no other loading changes it. So it comes after the other ones of its property. A
  // loading of the group would change it, so each loading is then on the property.
  const hasBase = loadings.some((item) => isOnBase(item) || loadingCovers(item, spec, settings).some((cover) => isBeside(item, cover)));
  const others = loadings.filter((one) => !isUplift(one));
  // A rate is on the running total. So when the loadings add, the factors come after the amounts.
  const plain = others.filter(({ share }) => share === undefined);
  // The loadings of a section that add are amounts too. A second such section is on the charge with the amounts of the first one.
  const sectionOf = ({ adds }: RatingItem) => (settings.loadings === "multiply" && settings.addAsText ? adds?.section : undefined);
  const sections = [...new Set(plain.flatMap((item) => sectionOf(item) ?? []))];
  const inOrder = settings.loadings === "add" ? [...plain.filter(({ isFactor }) => !isFactor), ...plain.filter(({ isFactor }) => isFactor)] : [...sections.flatMap((section) => plain.filter((item) => sectionOf(item) === section)), ...plain.filter((item) => sectionOf(item) === undefined)];
  // An uplift is on the premium with its other loadings, so it is on the group and comes last (F8, F17).
  for (const item of [...inOrder, ...others.filter((one) => one.share !== undefined && !isOnBase(one)), ...others.filter(isOnBase), ...loadings.filter(isUplift)]) {
    const isOfProperty = hasPropertyFactor(item, questions);
    for (const cover of loadingCovers(item, spec, settings)) {
      const isShareAmount = isBeside(item, cover);
      // Loadings that add are amounts on the charge of a property, so each one is on the property.
      const isAmount = item.share === undefined ? sectionOf(item) !== undefined || (settings.loadings === "add" && !isUplift(item) && !item.isFactor) : isOnBase(item) || isShareAmount;
      const isOnProperty = !isUplift(item) && (isAmount || item.share !== undefined || hasBase);
      const section = sectionOf(item);
      const before = section === undefined ? [] : loads.filter((load) => load.cover === cover && sections.indexOf(section) > sections.indexOf(sectionOf(spec.items.find(({ id }) => id === load.item)!) ?? "")).map(({ name }) => name);
      const on = before.length > 0 ? { on: before } : isShareAmount ? { on: loads.filter((load) => load.cover === cover && spec.items.some(({ id, share }) => id === load.item && share === undefined)).map(({ name }) => name) } : {};
      const group = groups.find((found) => found.cover === cover);
      const table = tables.get(cover);
      // A premium of the policy has no property, so a loading of a property cannot change it.
      if (group === undefined || (table === undefined && isOfProperty)) continue;
      if (table !== undefined && (isOnProperty || isOfProperty)) {
        const base = `${pascal(nameWords(item.id))}${pascal(cover)}`;
        const formName = `${base}${free((n) => `${table}_${base}${n}`)}`;
        const load: TableDiscount = { discountOrLoad: "Load", rateOrFixedAmount: "Rate", defaultValue: 0, cancellationAction: "ProRata", riskGroup: group.name, name: item.label, formName };
        tableOf(table)?.modifiers.push(load);
        loads.push({ item: item.id, cover, name: `${table}_${formName}`, level: "property", isAmount, ...on });
      } else {
        // The save adds "_<group>" to a name that does not end with it (QS/BLL/QuestionSetSerializerService.cs:1320-1385).
        const base = pascal(nameWords(item.id));
        const formName = `${base}${free((n) => `${base}${n}_${group.name}`)}_${group.name}`;
        const load: RiskGroupModifier = { text: item.label, formName, isRate: true, isFee: false, insurerValues: null, cancellationCalculation: "ProRata", type: "Load" };
        set.riskGroups.find(({ id }) => id === group.id)?.modifiers.push(load);
        loads.push({ item: item.id, cover, name: formName, level: "policy", isAmount, ...on });
      }
    }
  }

  const needsMinimum = spec.items.some(({ basis, cells }) => basis === "minimum" && cells.some(({ state }) => state === "built"));
  if (needsMinimum && !taken.has(MINIMUM_LOAD.formName.toLowerCase())) {
    main.modifiers.push({ ...MINIMUM_LOAD, isRate: false, isFee: true, insurerValues: null, cancellationCalculation: "ProRata", type: "Load" });
  }
  return { ok: true, prepared: { set, insurerId, groups, loads, mainId } };
}
