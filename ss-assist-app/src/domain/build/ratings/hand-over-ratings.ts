import { NO_RATINGS_TEXT } from "../../bundle/origin";
import { leftLine, NO_PRICE_TEXT } from "./left-texts";
import type { BundleInsurer } from "../../bundle/types";
import { NO_ID, type AddPart } from "../built-parts";
import { chargeLine, chargeLines, openCharges } from "./no-base-price";
import { namesCharge } from "./sentences";
import { noPriceReferrals } from "../rules/no-price-rules";
import type { RuleSource } from "../rules/record";
import { cellReferrals, type ReferCellView } from "../rules/refer-cells";
import { builtRatingRecord } from "./bundle-rating";
import { editPlaceText, editValue } from "./edit-words";
import { FIRST_SUM, OTHER_SUM } from "./example-cases";
import type { RatingSpec } from "./items";
import { loadingCovers, SOURCE_INSURER_ID } from "./prepare-set";
import { OTHER_TYPES, QUOTE_TYPE_LIST, type QuoteType } from "./quote-types";
import { questionWords } from "./questions";
import type { RateUnitState } from "./read";
import { notSentText } from "./unused-tables";
import { cellPlaces, EXAMPLE_IPT_RATE, noRowsOf, ratingOf, type RatingReview } from "./review";
import { idleLine } from "./no-price-texts";
import { amountLine } from "./rate-base";
import type { RatingSettings } from "./settings";

// What the rating gives to the hand over (slice 12 Part B Task 21): the question set with its groups and charges, one record for
// each type of quote, and each reason that blocks. The set starts from the set of the parts before it, so the rating is built again on that set.
//
// A decision with no default blocks. So does a value that can be a slip, until the person says that it is correct. A decision with a default
// is a note, so that the person sees what the rating does: the IPT rate of the scheme, the switches, and each other question of the checks.

const list = new Intl.ListFormat("en-GB");
const many = (count: number, one: string, more: string) => `${count} ${count === 1 ? one : more}`;

export const RATINGS_HAND_OVER_TEXT = {
  notRead: "Assist did not read the rates yet. Read the rates, or choose to import with no ratings.",
  waiting: (places: readonly string[]) => `Assist did not read the rates of these parts of the specification yet: ${list.format(places)}. Go on with the rates.`,
  failed: (places: readonly string[]) => `The call for the rates failed for these parts of the specification: ${list.format(places)}. Run them again.`,
  decision: (place: string, reason: string) => `The rating needs a decision for ${place}. ${reason}`,
  answer: (place: string, reason: string) => `The rating needs your answer for ${place}. ${reason}`,
  level: (covers: readonly string[]) => `Give the authority level for the referral of ${list.format(covers)}. ${covers.length === 1 ? "This cover has" : "These covers have"} no price in the rating, so a case with ${covers.length === 1 ? "it" : "one of them"} refers to an underwriter.`,
  levelCells: (places: readonly string[]) => `Give the authority level for the referrals of the rating: ${places.join("; ")}.`,
  refersCells: (places: readonly string[], level: number) => `No rule of the specification refers these cases, so Assist made the rules with the authority level ${level}: ${places.join("; ")}. You can take a rule out here or in SchemeServe.`,
  widerCells: (places: readonly string[]) => `The table of the properties has no key column, so these rules do not test the cover. They also refer a property without the cover: ${places.join("; ")}.`,
  pricedCells: (places: readonly string[]) => `You gave a price in place of Refer, but a rule of the specification still refers these cases: ${places.join("; ")}. The price does not stop the referral.`,
  withoutCells: (places: readonly string[]) => `You chose no referral for these cases of the rating: ${places.join("; ")}.`,
  stillCells: (places: readonly string[], tables: readonly string[]) => `You cleared the referral for these cases of the rating: ${places.join("; ")}. ${list.format(tables)} still ${tables.length === 1 ? "refers" : "refer"} them, so the cases go to an underwriter.`,
  noReferral: (covers: readonly string[]) => `The bundle has no referral for ${list.format(covers)}, and the rating has no full price for ${covers.length === 1 ? "it" : "them"}. Report this fault of Assist.`,
  refers: (cover: string, level: number, always = false) => `${cover} has no price in the rating. ${always ? "Each case of this scheme" : "A case with it"} refers to an underwriter with the authority level ${level}. You can take the rule out here or in SchemeServe.`,
  refersMinimum: (label: string, level: number) => `${label}: the rating does not have this smallest premium. A new policy or a renewal with a lower premium for this cover refers to an underwriter with the authority level ${level}. Nobody tested this kind of rule in SchemeServe yet, so check one such case there. You can take the rule out here or in SchemeServe.`,
  withoutMinimum: (label: string) => `${label}: the rating does not have this smallest premium. You chose to give a lower premium with no referral.`,
  refersAlready: (cover: string, references: readonly string[]) => `${cover} has no price in the rating. A rule of the specification${references.length === 0 ? "" : ` (${list.format(references)})`} already refers a case with it.`,
  without: (cover: string) => `${cover} has no price in the rating. You chose to give a price without it.`,
  notEqual: (cases: readonly string[]) => `The two calculations of Assist do not agree for ${cases.length === 1 ? "this case" : "these cases"}: ${list.format(cases)}. So Assist does not know if the rating is correct. Change the values of the rating, or import with no ratings.`,
  refused: (cells: readonly string[]) => `The rating did not take the text that you typed for ${list.format(cells)}. Correct the text, or press Escape in the cell to keep the old value.`,
  gone: (place: string) => `Your change of ${place} is not in the rating, because the specification no longer has this row. Remove the change, or make it again.`,
  moved: (place: string) => `You changed ${place}, and the specification now has this row for other answers. Keep the change, or use the value of the specification.`,
  fault: (reason: string) => `The rating: ${reason}`,
  // The name of the insurer in the mapping review. SchemeServe never gets it, because the person chooses the insurer there.
  insurer: "Insurer of the new rating",
  built: (tables: number, rows: number) => `The bundle has one First Premium rating with ${many(tables, "table", "tables")} and ${many(rows, "row", "rows")}. Choose its insurer in the mapping review.`,
  route: "Assist posts the First Premium rating after Publish, because SchemeServe gives the ids only then. In the import proposal, you can take the rating as a file in place of the post, and upload it yourself.",
  others:
    "The bundle also has an Adjustment and a Renewal rating with the same rates. Assist does not post them, because a post would delete the First Premium rating. After Publish, the result of the import gives them as files. The scheme is not complete until a person uploads the two files in the admin site of SchemeServe.",
  withoutOthers: (isIptOnFee: boolean) =>
    isIptOnFee
      ? "Upload the Adjustment file before the first adjustment. Without it, SchemeServe charges the full IPT again for each adjustment, because this rating sets IPT as an amount. Without the Renewal file, a renewal does not use the rates."
      : "Without the two files, an adjustment does not change the premium, and a renewal does not use the rates.",
  sameFee: (type: (typeof OTHER_TYPES)[number]) => `The specification gives no fee for ${type === "adjustment" ? "an adjustment" : "a renewal"}. Its rating uses the fee of a new policy.`,
  uplift: "The renewal uses the current rates and then the uplift, and not the expiring premium.",
  afterRenewal: (example: RatingReview["afterRenewal"]) =>
    `The Adjustment rating does not set the renewal uplift, because the case keeps it. Check the price of an adjustment after a renewal in SchemeServe.${example === undefined ? "" : ` Example after a renewal: ${example.label}. The sums insured are £${Number(FIRST_SUM).toLocaleString("en-GB")} and £${Number(OTHER_SUM).toLocaleString("en-GB")}. Assist expects a total of £${example.total}.`}`,
  noIptOthers: "SchemeServe gives the IPT rate of the scheme to a new case only. Give the IPT rate, or check IPT on an adjustment and a renewal in SchemeServe.",
  iptAdjustment: "On an adjustment, IPT is on the premium only, because SchemeServe calculates it from the difference of the premium.",
  noRate: `Assist built no rate from the specification, so the bundle has no rating. ${NO_PRICE_TEXT}`,
  acceptNoRating: `The specification has prices, and Assist built no rate from them. ${NO_PRICE_TEXT} Accept this in the part "Rating", or choose to import with no ratings.`,
  noRateTexts: (lines: readonly string[]) => `These texts of the specification have a price, and Assist built no rate from them: ${lines.map((line) => line.replace(/\.$/, "")).join("; ")}.`,
  noCharge: (lines: readonly string[]) => `The rating does not use these texts about a charge, so the price can be without it: ${lines.join("; ")}. Set each charge by hand, or add it to the rating.`,
  noItem: (places: readonly string[]) => `Assist gives no rate for these parts of the specification: ${list.format(places)}. Compare them with the rating.`,
  noIpt: `The specification gives no IPT rate. The example prices use ${EXAMPLE_IPT_RATE}%, but the posted rating sets no IPT. A new case takes the IPT rate of the scheme.`,
  iptFees: (text: string) => `The specification names fees beside IPT: "${text}". The rating puts IPT on the premium only. You can change this with the switch for IPT.`,
  ipt: (isOnFee: boolean) => `IPT is on ${isOnFee ? "the premium and the policy fee" : "the premium only"}.`,
  loadings: (how: RatingSettings["loadings"]) => (how === "multiply" ? "Two loadings on one case multiply." : "Two loadings on one case add."),
  covers: (label: string, covers: readonly string[]) => `The specification names no cover for ${label}. It changes ${covers.length === 0 ? "no cover" : list.format(covers)}.`,
  idle: (texts: readonly string[]) => `The rating does not use these texts, because you said that they change no price. ${texts.join(" ")}`,
  amounts: (lines: readonly string[]) => `You said that these amounts are correct. ${lines.join(" ")}`,
  asked: (place: string, reason: string) => `Assist used its default for ${place}. ${reason}`,
  changed: (place: string, now: string, was: string | null) => `You changed ${place}: ${now}. The specification has ${was ?? "no value"}.`,
  absent: (label: string, reason: string, source = "") => `${label} is not in the rating. ${reason}${source === "" ? "" : ` The specification says: "${source}"${source.endsWith(".") ? "" : "."}`}`,
} as const;

export type RatingsHandOver = {
  review: Pick<RatingReview, "read" | "spec" | "places" | "open" | "agreed" | "notBuilt" | "noPrice" | "referCells" | "iptRate" | "notEqual" | "afterRenewal">;
  settings: RatingSettings;
  // The names of the cells with a text that the editor did not take.
  refused?: readonly string[];
  // The units of the read (readUnits).
  units: readonly Pick<RateUnitState, "state" | "unit">[];
};

// The text of the specification on one line. A table has a row for each line.
const quoted = (source = "") => source.split("\n").map((line) => line.replace(/^[\s|]+|[\s|]+$/g, "").replace(/^[-*+]\s+/, "")).filter((line) => line !== "").join("; ");

// A fault of one rule of the calculation can be in each cell, so a long list names the first ones and the count of the others.
const shortList = (names: readonly string[]) => (names.length <= 6 ? names : [...names.slice(0, 5), `${names.length - 5} more`]);

// The cells that the person cleared. Another table can still refer the cases of one, and the note then names that table.
export function withoutNotes(views: readonly ReferCellView[]): string[] {
  const groups = new Map<string, ReferCellView[]>();
  const tablesOf = new Map<string, readonly string[]>();
  for (const view of views) {
    if (view.state !== "without") continue;
    const tables = view.stillBy ?? [];
    const key = JSON.stringify(tables);
    tablesOf.set(key, tables);
    groups.set(key, [...(groups.get(key) ?? []), view]);
  }
  return [...groups].map(([key, own]) => (tablesOf.get(key)!.length === 0 ? RATINGS_HAND_OVER_TEXT.withoutCells(cellPlaces(own)) : RATINGS_HAND_OVER_TEXT.stillCells(cellPlaces(own), tablesOf.get(key)!)));
}

// The rules for the option referrals of rulesParts. Give none with "Import with no ratings".
export const ratingReferrals = ({ noPrice, referCells }: Pick<RatingReview, "noPrice" | "referCells">): RuleSource[] => [...noPriceReferrals(noPrice), ...cellReferrals(referCells)];

// The lines of the tax item that name fees, such as "taxable premium and taxable fees".
const feeWords = ({ items }: RatingSpec): string[] =>
  items.filter(({ basis }) => basis === "tax").flatMap(({ source }) => source.text.split("\n").filter((line) => /\bfees?\b/i.test(line)).map((line) => line.replace(/^[\s|]+|[\s|]+$/g, "")));

const NO_INSURER: Omit<BundleInsurer, "sourceId" | "name"> = { prefix: "", policyRefPrefix: "", fullname: "", regulator: null, tradeDeclaration: null };

// given is undefined before the read. withoutRatings is the choice of the person to import with no ratings.
export function ratingsPart(given: RatingsHandOver | undefined, { withoutRatings = false }: { withoutRatings?: boolean } = {}): AddPart {
  if (withoutRatings) return () => ({ withoutRatings: true, notes: [NO_RATINGS_TEXT] });
  if (given === undefined) return () => ({ reasons: [RATINGS_HAND_OVER_TEXT.notRead] });
  return ({ set, parts }) => {
    const { say } = questionWords(set);
    const { reasons = [], notes = [], ...part } = partOf(given, set, parts.rules);
    return { ...part, reasons: reasons.map(say), notes: notes.map(say) };
  };
}

// The charges of the specification with no price in the rating. The agreement about the unused texts is for a list, so each charge of that list
// keeps its own words here.
function missingCharges({ spec, agreed }: Pick<RatingReview, "spec" | "agreed">, set: Parameters<AddPart>[0]["set"]): string[] {
  const lines = agreed.flatMap(({ texts: own = [] }) => own).filter(({ text, words, table }) => (table === undefined ? namesCharge(text, words) : table.hasPriceWord));
  const open = chargeLines(openCharges(spec, set));
  return [...new Set([...open, ...lines.map(({ item, label, section, text, table }) => {
    const place = item === "" ? label : section;
    return table === undefined ? chargeLine({ section: place, text: text.replace(/\.$/, "") }) : `${text.replace(/\.$/, "")} (${place})`;
  })])];
}

function partOf({ review, settings, units, refused = [] }: RatingsHandOver, set: Parameters<AddPart>[0]["set"], rules: Parameters<AddPart>[0]["parts"]["rules"]): ReturnType<AddPart> {
  const TEXT = RATINGS_HAND_OVER_TEXT;
  const { read, spec, places, open, agreed, notBuilt, noPrice, referCells, iptRate, notEqual, afterRenewal } = review;
  const titles = (state: RateUnitState["state"]) => [...new Set(units.filter((one) => one.state === state).map(({ unit }) => (unit.sectionTitle.trim() === "" ? "a part with no title" : `"${unit.sectionTitle}"`)))];
  const some = (found: readonly string[], text: (places: readonly string[]) => string) => (found.length === 0 ? [] : [text(found)]);
  const itemOf = (id: string) => read.items.find((item) => item.id === id);
  const placeOf = ({ item, label }: { item: string; label: string }) => {
    const own = itemOf(item)?.label;
    return own === undefined || own === label ? label : `${own}, ${label}`;
  };

  const unread = [...some(titles("waiting"), TEXT.waiting), ...some(titles("failed"), TEXT.failed)];
  const missing = some(titles("not-built"), TEXT.noItem);
  const notSent = some(read.notSent ?? [], notSentText);
  if (read.items.length === 0) {
    // The question is about the full read, so it comes after the last call.
    const isOpen = unread.length === 0 && open.some(({ blocks }) => blocks);
    const lines = [...open, ...agreed].flatMap(({ texts = [] }) => texts.map(leftLine));
    return { reasons: [...unread, ...(isOpen ? [TEXT.acceptNoRating] : [])], notes: [TEXT.noRate, ...some(lines, TEXT.noRateTexts), ...missing, ...notBuilt.map((one) => TEXT.absent(one.label, one.reason, quoted(one.source))), ...notSent] };
  }

  // The part of the rules comes first, so its records show that the caller gave it each referral.
  const ruleText = JSON.stringify(rules.map(({ record }) => record.body));
  const noReferral = noPrice.filter((view) => (view.state === "refers" && !ruleText.includes(JSON.stringify(view.source.result.reason))) || (view.state === "refers-already" && rules.length === 0));
  const cellsIn = (state: ReferCellView["state"]) => referCells.filter((view) => view.state === state);
  const cellsNoReferral = referCells.filter((view) => (view.state === "refers" && !ruleText.includes(JSON.stringify(view.source.result.reason))) || (view.state === "refers-already" && !view.isPriced && rules.length === 0));
  const blocking = [
    ...unread,
    ...some(cellPlaces(cellsIn("needs-level")), TEXT.levelCells),
    ...some(cellPlaces(cellsNoReferral), TEXT.noReferral),
    ...some(noPrice.filter(({ state }) => state === "needs-level").map(({ cover }) => cover), TEXT.level),
    ...some(noReferral.map(({ cover }) => cover), TEXT.noReferral),
    ...open.filter(({ kind }) => kind === "cell").map((one) => TEXT.decision(placeOf(one), one.reason)),
    ...open.filter(({ blocks }) => blocks).map((one) => TEXT.answer(placeOf(one), one.reason)),
    ...some(refused, TEXT.refused),
    ...some(shortList(notEqual.map(({ label }) => label)), TEXT.notEqual),
    ...places.filter(({ state }) => state === "gone").map(({ edit }) => TEXT.gone(editPlaceText(edit, itemOf(edit.item)))),
    // The person typed the value for other answers. A new value of the same row is a note only.
    ...places.filter((place) => place.state === "spec-changed" && place.whenNow !== undefined).map(({ edit }) => TEXT.moved(editPlaceText(edit, itemOf(edit.item)))),
  ];
  const { rating, prepared } = ratingOf(spec, set, settings, iptRate);
  if (!rating.ok || prepared === undefined) return { reasons: [...blocking, ...(rating.ok ? [] : rating.reasons).map(TEXT.fault)], notes: missing };
  const { body, rows } = rating.built;
  // checkItems runs for the three types at one time, so the other two have no fault of their own.
  const bodies = QUOTE_TYPE_LIST.flatMap((type: QuoteType) => {
    const made = ratingOf(spec, set, settings, iptRate, type).rating;
    return made.ok ? [made.built.body] : [];
  });
  const faults = bodies.flatMap((one) => {
    const record = builtRatingRecord(one, prepared, NO_ID);
    return record.ok ? [] : [TEXT.fault(record.reason)];
  });
  if (faults.length > 0) return { reasons: [...blocking, ...faults], notes: missing };

  const { textOf } = questionWords(set);
  const hasFee = (type: (typeof OTHER_TYPES)[number] | undefined) => spec.items.some(({ basis, appliesTo }) => basis === "fee" && appliesTo === type);
  const hasUplift = spec.items.some(({ basis, appliesTo }) => basis === "loading" && appliesTo === "renewal");
  const loadings = spec.items.filter(({ basis }) => basis === "loading");
  return {
    set: prepared.set,
    parts: {
      ratings: bodies.map((one) => (id) => {
        const made = builtRatingRecord(one, prepared, id);
        if (!made.ok) throw new Error(made.reason);
        return made;
      }),
      // A set of a reference scheme can have its own insurer, and the bundle then holds it already.
      insurers: prepared.insurerId === SOURCE_INSURER_ID ? [{ sourceId: SOURCE_INSURER_ID, name: TEXT.insurer, ...NO_INSURER }] : [],
    },
    reasons: blocking,
    notes: [
      TEXT.built(body.tables.length, rows.length),
      TEXT.route,
      TEXT.others,
      TEXT.withoutOthers(settings.iptOnFee),
      ...OTHER_TYPES.filter((type) => hasFee(undefined) && !hasFee(type)).map(TEXT.sameFee),
      ...(hasUplift ? [TEXT.uplift, TEXT.afterRenewal(afterRenewal)] : []),
      ...missing,
      ...referCells.flatMap((view) => (view.state === "refers" ? [view.level] : [])).slice(0, 1).map((level) => TEXT.refersCells(cellPlaces(cellsIn("refers")), level)),
      ...some(cellPlaces(referCells.filter(({ isWider }) => isWider)), TEXT.widerCells),
      ...some(cellPlaces(referCells.filter(({ isPriced }) => isPriced)), TEXT.pricedCells),
      ...withoutNotes(referCells),
      ...noPrice.flatMap((view) => (view.state === "refers" ? [view.isMinimum ? TEXT.refersMinimum(view.cover, view.level) : [TEXT.refers(view.cover, view.level, view.always), ...(view.about ?? "" ? [view.about] : [])].join(" ")] : view.state === "refers-already" ? [TEXT.refersAlready(view.cover, view.references)] : view.state === "without" ? [view.isMinimum ? TEXT.withoutMinimum(view.cover) : TEXT.without(view.cover)] : [])),
      ...some(missingCharges(review, set), TEXT.noCharge),
      ...(iptRate === undefined ? [TEXT.noIpt, TEXT.noIptOthers] : []),
      TEXT.ipt(settings.iptOnFee),
      ...(settings.iptOnFee ? [TEXT.iptAdjustment] : []),
      ...(settings.iptOnFee ? [] : feeWords(spec).map(TEXT.iptFees)),
      ...(loadings.length > 1 ? [TEXT.loadings(settings.loadings)] : []),
      ...loadings.filter(({ covers }) => covers === undefined).map((item) => TEXT.covers(item.label, loadingCovers(item, spec, settings))),
      ...agreed.flatMap(({ idle = [] }) => some(idle.map(idleLine), TEXT.idle)),
      ...agreed.flatMap(({ amounts = [] }) => some(amounts.map(amountLine), TEXT.amounts)),
      ...open.filter(({ kind, blocks }) => kind === "check" && !blocks).map((one) => TEXT.asked(placeOf(one), one.reason)),
      ...places.flatMap(({ state, edit }) => {
        if (state === "gone" || !("to" in edit)) return [];
        const isOpen = edit.kind === "result" && edit.was.state === "decision";
        return [TEXT.changed(editPlaceText(edit, itemOf(edit.item)), editValue(edit, edit.to, textOf), isOpen ? null : editValue(edit, edit.was, textOf))];
      }),
      ...[...notBuilt, ...noRowsOf(spec, set, settings, iptRate).map((one) => ({ ...one, source: undefined }))].map((one) => TEXT.absent(one.label, one.reason, quoted(one.source))),
      ...notSent,
    ],
  };
}
