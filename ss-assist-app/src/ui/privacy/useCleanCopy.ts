import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { findPersonal, type ModelKind } from "../../domain/privacy/find";
import type { Leftover } from "../../domain/privacy/leftovers";
import { reviewValues, valueAt, type Choice, type Choices, type ReviewValue, type SourceText } from "../../domain/privacy/replace";

// The decisions of the person about one clean copy (slice 13 Task 43). They stay in the React state of the panel only, and
// they go with the document. Nothing here goes to storage, a log, a usage event, or a request.

export type AddRefusal = "missing" | "known";

const NO_CHOICE: Choice = {};

// isChecked: each part of the document has an answer of the model. Without it, a real name can be in the copy and in no list. So
// the person cannot sign off the copy, and nothing can use it.
export function useCleanCopy(isChecked: boolean) {
  // The dates of birth move by another number of days in each review.
  const [seed] = useState(() => crypto.getRandomValues(new Uint32Array(1))[0]!);
  const [choices, setChoices] = useState<Choices>(() => new Map());
  const [added, setAdded] = useState<readonly ReviewValue[]>([]);
  // The normal words that the person keeps, one for each place.
  const [allowed, setAllowed] = useState<ReadonlySet<string>>(() => new Set());
  // The copy that the person signed off. Another copy, or another decision, needs a new one.
  const [signed, setSigned] = useState<{ text: string; allowed: ReadonlySet<string> } | null>(null);

  const choose = useCallback((key: string, next: (old: Choice) => Choice) => setChoices((old) => new Map(old).set(key, next(old.get(key) ?? NO_CHOICE))), []);

  const add = useCallback((source: SourceText, values: readonly ReviewValue[], kind: ModelKind, text: string): AddRefusal | null => {
    const { values: found, refused } = findPersonal(source.text, [{ kind, quote: text }]);
    const one = found.find(({ by }) => by === "model");
    if (one === undefined) return refused.length > 0 ? "missing" : "known";
    const places = JSON.stringify(one.places);
    if (values.some((value) => JSON.stringify(value.places) === places)) return "known";
    setAdded((old) => [...old, ...reviewValues([one], source.text, values).map((value) => ({ ...value, key: `person:${value.key}`, by: "person" as const }))]);
    return null;
  }, []);

  const replaceAt = useCallback(
    (source: SourceText, { kind, start, end }: Leftover) => {
      const value = valueAt(source, kind, start, end);
      setAdded((old) => (old.some(({ key }) => key === value.key) ? old : [...old, value]));
      choose(value.key, () => ({ action: "replace" }));
    },
    [choose],
  );

  const removeAdded = useCallback((key: string) => {
    setAdded((old) => old.filter((value) => value.key !== key));
    setChoices((old) => new Map([...old].filter(([one]) => one !== key)));
  }, []);

  const allow = useCallback((ids: readonly string[]) => setAllowed((old) => new Set([...old, ...ids])), []);
  const askAgain = useCallback((ids: readonly string[]) => setAllowed((old) => new Set([...old].filter((id) => !ids.includes(id)))), []);

  // The browser keeps the bytes of a download for some time. They go with the document.
  const downloads = useRef<(() => void)[]>([]);
  // The decisions in the last download. A later decision is in no file.
  const [inFile, setInFile] = useState<{ choices: Choices; added: readonly ReviewValue[] } | null>(null);
  const keepDownload = useCallback(
    (release: () => void) => {
      downloads.current.push(release);
      setInFile({ choices, added });
    },
    [choices, added],
  );
  const isDownloaded = isChecked && inFile !== null && inFile.choices === choices && inFile.added === added;
  useEffect(
    () => () => {
      for (const release of downloads.current.splice(0)) release();
    },
    [],
  );
  const sign = useCallback((text: string | null) => setSigned(text === null || !isChecked ? null : { text, allowed }), [allowed, isChecked]);
  const isSigned = useCallback((text: string) => isChecked && signed !== null && signed.text === text && signed.allowed === allowed, [isChecked, signed, allowed]);

  return useMemo(() => ({ seed, choices, added, allowed, choose, add, replaceAt, removeAdded, allow, askAgain, keepDownload, isDownloaded, sign, isSigned }), [seed, choices, added, allowed, choose, add, replaceAt, removeAdded, allow, askAgain, keepDownload, isDownloaded, sign, isSigned]);
}

export type CleanCopyState = ReturnType<typeof useCleanCopy>;
