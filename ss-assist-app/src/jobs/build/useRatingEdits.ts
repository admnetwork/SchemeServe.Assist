import { useCallback, useMemo, useState } from "react";
import { agree, bandFromText, changeAmount, changeLimits, changeBand, changeBands, changeChoice, changeCovers, changeResult, changeSumOf, keepEdit, leaveOut, referCover, resultFromText, stateOf, undoEdit, undoPart, onlyPart, type BandEnd, type RatingEdit, type SumOf } from "../../domain/build/ratings/edits";
import { caseForCell, exampleCases, ROW_CASE } from "../../domain/build/ratings/example-cases";
import type { Basis, CellState, RatingSpec } from "../../domain/build/ratings/items";
import { questionWords, ratedQuestions } from "../../domain/build/ratings/questions";
import { coversOf, notEqualOf, reviewRating, settingEffects, specPrices, withoutLeaveOut, withTax } from "../../domain/build/ratings/review";
import type { AmountPart } from "../../domain/build/ratings/rate-base";
import { RATING_SETTINGS, type RatingSettings } from "../../domain/build/ratings/settings";
import type { SpecReferrals } from "../../domain/build/rules/no-price-rules";
import type { QuestionSet } from "../../domain/question-set/types";

// The state of the rating editor (slice 12 Part B Task 20): the changes of the person and the switches. The job holds no view,
// so each design of the UI can use it. It stays in React state only, and no browser storage gets it.

export type RatingRow = { item: string; cell: number };
export type SwitchKey = "loadings" | "addAsText" | "shareOn" | "iptOnFee" | "loadingCovers" | "theftExposedCovers" | "pricedWithout" | "cellsWithoutRule" | "textsWithPrice" | "noPriceLevel";
const SWITCHES: readonly SwitchKey[] = ["loadings", "addAsText", "shareOn", "iptOnFee", "loadingCovers", "theftExposedCovers", "pricedWithout", "cellsWithoutRule", "textsWithPrice", "noPriceLevel"];

export { ROW_CASE };

type Options = {
  // The items that Assist read (ratingSpecOf). A new read gives a new value, and the changes stay. Keep the same value between renders.
  read: RatingSpec;
  set: QuestionSet;
  // The build of the changes. A new value starts with no change.
  owner?: unknown;
  // What the review of the rules gives (specReferrals). Keep the same value between renders.
  rules?: SpecReferrals;
};

const sorted = (value: unknown) => JSON.stringify(Array.isArray(value) ? [...value].sort() : value);

export function useRatingEdits({ read, set, owner, rules }: Options) {
  const [edits, setEdits] = useState<readonly RatingEdit[]>([]);
  const [settings, setAll] = useState<RatingSettings>(RATING_SETTINGS);
  // The row that the person is in, and the row of the last change. Enter moves the person to the next row, and the example must still show
  // what the change did. So the changed row stays until the next change.
  const [focused, setFocused] = useState<RatingRow | null>(null);
  const [changed, setChanged] = useState<RatingRow | null>(null);
  // The rows of each table with a text that the rating did not take.
  const [refusedRows, setRefusedRows] = useState<Readonly<Record<string, readonly RatingRow[]>>>({});
  const [heldFor, setHeldFor] = useState<unknown>(owner);
  if (heldFor !== owner) {
    setHeldFor(owner);
    setEdits([]);
    setAll(RATING_SETTINGS);
    setFocused(null);
    setChanged(null);
    setRefusedRows({});
  }
  const row = changed ?? focused;
  const words = useMemo(() => questionWords(set), [set]);
  const asked = useMemo(() => ratedQuestions(set), [set]);
  const source = useMemo(() => withTax(read), [read]);
  // The cases come from the specification, so a change of the person does not change the case that shows its effect.
  const cases = useMemo(() => exampleCases(source, set), [source, set]);
  const before = useMemo(() => specPrices(source, set, cases), [source, set, cases]);
  // Each cell needs two calculations, so a move to another row does not make them again.
  const notEqual = useMemo(() => notEqualOf({ read: source, set, edits, settings }), [source, set, edits, settings]);
  const review = useMemo(() => {
    const priced = row === null ? undefined : caseForCell(withoutLeaveOut(source, edits), set, row.item, row.cell);
    if (row === null || priced === undefined) return reviewRating({ read: source, set, edits, settings, cases, rules }, before, notEqual);
    const label = source.items.find(({ id }) => id === row.item)?.cells[row.cell]?.label ?? "";
    const own = { id: ROW_CASE, label, priced };
    return reviewRating({ read: source, set, edits, settings, cases: [...cases, own], rules }, [...before, ...specPrices(source, set, [own])], notEqual);
  }, [source, set, edits, settings, cases, before, notEqual, row, rules]);
  const refused = useMemo(
    () =>
      Object.values(refusedRows).flat().flatMap((one) => {
        const item = review.shown.items.find(({ id }) => id === one.item);
        const cell = item?.cells[one.cell];
        return item === undefined || cell === undefined ? [] : [{ ...one, label: cell.label === item.label ? cell.label : `${item.label}, ${cell.label}` }];
      }),
    [refusedRows, review.shown],
  );
  const effects = useMemo(() => settingEffects({ read: source, set, edits, settings, cases }), [source, set, edits, settings, cases]);
  const switched = useMemo(() => SWITCHES.filter((key) => sorted(settings[key]) !== sorted(RATING_SETTINGS[key])), [settings]);

  // Gives the message of a text that the cell cannot take.
  const typeResult = (item: string, cell: number, text: string): string | undefined => {
    const now = cellOf(review.shown, item, cell);
    if (now === undefined) return undefined;
    const typed = resultFromText(text, now.basis, now.state, cellOf(source, item, cell)?.state);
    if (!typed.ok) return typed.message;
    setEdits((old) => changeResult(source, old, item, cell, typed.to));
    setChanged({ item, cell });
    return undefined;
  };
  const typeBand = (item: string, cell: number, factor: number, end: BandEnd, text: string): string | undefined => {
    const typed = bandFromText(text);
    if (!typed.ok) return typed.message;
    setEdits((old) => changeBand(source, old, item, cell, factor, end, typed.to));
    setChanged({ item, cell });
    return undefined;
  };
  const undoAll = useCallback(() => {
    setEdits([]);
    setAll(RATING_SETTINGS);
    setChanged(null);
  }, []);

  // What the person chose. It stays the same object while the person only moves, so a caller can compare it.
  const content = useMemo(() => ({ edits, settings }), [edits, settings]);

  return {
    review,
    // The cells with a text that the rating did not take. The import must not go on with the old value.
    refused,
    setRefused: useCallback((table: string, rows: readonly RatingRow[]) => setRefusedRows((old) => (rows.length === 0 && (old[table] ?? []).length === 0 ? old : { ...old, [table]: rows })), []),
    content,
    settings,
    // What the other choice of each switch does.
    effects,
    // The switches that are not at their default.
    switched,
    // The person chose a level for the referrals, or cleared one. A bundle with no rules does not have this choice.
    hasReferralChoice: settings.noPriceLevel !== undefined || settings.cellsWithoutRule.length + settings.pricedWithout.length > 0,
    // The number of the changes that a leave drops.
    changes: review.places.filter(({ edit }) => edit.kind !== "agree").length + review.agreed.length + switched.length,
    // True for a column of the properties.
    isOfProperty: (question: string) => asked.get(question)?.table !== undefined,
    // The words of the questions of the set.
    ...words,
    typeResult,
    typeBand,
    // No loading for the numbers above the last band.
    setNoLoading: (item: string, cell: number) => {
      const reason = source.items.find(({ id }) => id === item)?.cells[cell]?.noRate;
      if (reason === undefined) return;
      setEdits((old) => changeResult(source, old, item, cell, { state: "not-built", reason }));
      setChanged({ item, cell });
    },
    setDiscount: (item: string, cell: number, isDiscount: boolean) => {
      const now = cellOf(review.shown, item, cell);
      if (now?.state.state !== "built") return;
      const { discount: _, ...state } = now.state;
      setEdits((old) => changeResult(source, old, item, cell, isDiscount ? { ...state, discount: true } : state));
      setChanged({ item, cell });
    },
    setCovers: (item: string, covers: string[]) => {
      const isExposed = source.items.find(({ id }) => id === item)?.theftExposedOnly;
      const defaults = coversOf(isExposed ? settings.theftExposedCovers : settings.loadingCovers, source.covers);
      setEdits((old) => changeCovers(source, old, item, covers, defaults));
    },
    // The row of a fixed price that the rating uses. null: each case refers.
    setChoice: (item: string, to: string | null) => {
      setEdits((old) => changeChoice(source, old, item, to));
      const cell = source.items.find(({ id }) => id === item)?.cells.findIndex(({ label }) => label === to) ?? -1;
      if (cell !== -1) setChanged({ item, cell });
    },
    // What the rate of a band is on.
    setBands: (item: string, to: "full" | "slices") => setEdits((old) => changeBands(source, old, item, to)),
    // What the limits of the slices are for. One answer is for all the items of the question.
    setSumOf: (items: readonly string[], to: SumOf) => setEdits((old) => changeSumOf(source, old, items, to)),
    // Another question for the amount of a price, and one part of a cover in place of all its parts.
    setAmount: (part: Pick<AmountPart, "kind" | "item">, to: string) => setEdits((old) => changeAmount(source, old, part, to)),
    setLimits: (cover: string, stay: boolean) => setEdits((old) => changeLimits(old, cover, stay)),
    setOnePart: (cover: string, part: string) => setEdits((old) => onlyPart(source, old, cover, part)),
    referCover: (items: readonly string[]) => setEdits((old) => items.reduce<readonly RatingEdit[]>((all, item) => referCover(source, all, item), old)),
    leaveOut: (item: string) => setEdits((old) => leaveOut(source, old, item)),
    agree: (item: string, reason: string, label?: string) => setEdits((old) => agree(old, item, reason, label)),
    keep: (key: string) => setEdits((old) => keepEdit(source, old, key)),
    // The way back of one column of a cell.
    undoPart: (item: string, cell: number, part: "value" | "direction") => {
      setEdits((old) => undoPart(source, old, item, cell, part));
      setChanged({ item, cell });
    },
    undo: (key: string) => setEdits((old) => undoEdit(old, key)),
    undoAll,
    setSettings: (change: Partial<Pick<RatingSettings, SwitchKey>>) => setAll((old) => ({ ...old, ...change })),
    // The row that the person is in. The last example uses it before the first change.
    showRow: useCallback((next: RatingRow | null) => setFocused((old) => (old?.item === next?.item && old?.cell === next?.cell ? old : next)), []),
  };
}

export type RatingEdits = ReturnType<typeof useRatingEdits>;

// The cell with its change, and the basis of its item.
function cellOf(shown: RatingSpec, itemId: string, cell: number): { basis: Basis; state: CellState } | undefined {
  const item = shown.items.find(({ id }) => id === itemId);
  const found = item?.cells[cell];
  if (item === undefined || found === undefined) return undefined;
  return { basis: item.basis, state: stateOf(found) };
}
