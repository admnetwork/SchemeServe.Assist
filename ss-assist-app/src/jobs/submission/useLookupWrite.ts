import { useCallback, useMemo, useState, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import type { ApiClient } from "../../client/api";
import { lookupValues } from "../../domain/ingest/lookup-row";
import type { Session } from "../../client/session";
import { lookupOptions } from "../../domain/ingest/set-behaviour";
import { lookupIdOf } from "../../domain/ingest/manual-rows";
import type { DecisionRegistry } from "../../domain/ingest/review";
import type { Source } from "../../domain/proposal";
import type { LookupWrite } from "./useAddLookupValue";
import type { LookupState } from "./decision-words";
import { setBehaviour } from "../../domain/ingest/set-behaviour";
import { type Loaded, type IngestState, fold } from "./submission-state";

// "Add a value to this list" for the lookups of a submission. useAddLookupValue.ts does the write after the person confirms.

type LookupWriteInput = {
  loaded: Loaded | undefined;
  session: Session;
  environment: Session["identity"]["environment"];
  clientOf: (jobId: string) => ApiClient;
  token: MutableRefObject<number>;
  isCurrent: (own: number) => boolean;
  requested: MutableRefObject<Map<number, Promise<string[] | undefined>>>;
  answer: (name: string, value: string) => void;
  setLookups: Dispatch<SetStateAction<ReadonlyMap<number, LookupState>>>;
  setState: Dispatch<SetStateAction<IngestState>>;
  setRegistry: Dispatch<SetStateAction<DecisionRegistry>>;
  setSources: Dispatch<SetStateAction<Source[]>>;
  // Null makes the check run again, also for the same answers.
  setSent: (sent: null) => void;
};

export function useLookupWrite({ loaded, session, environment, clientOf, token, isCurrent, requested, answer, setLookups, setState, setRegistry, setSources, setSent }: LookupWriteInput) {
  // One new value of a data lookup (AddLookupValue.tsx). The list of the read-back replaces the options in the rows, in the
  // review, and in the sources. The value is the answer of the person, and the check runs again, also for the same answers.
  const [addedValues, setAddedValues] = useState<ReadonlyMap<number, readonly string[]>>(() => new Map());
  const [addingValue, setAddingValue] = useState(false);
  const lookupWrite = useMemo((): LookupWrite | undefined => {
    if (!loaded || session.identity.readOnly) return undefined;
    const own = token.current;
    const ids = new Map<string, number>();
    for (const page of setBehaviour(loaded.set, loaded.quoteType).pages) {
      for (const { name, options } of page.questions) {
        const id = options.kind === "lookup" ? lookupIdOf(options.lookupId) : null;
        if (id !== null) ids.set(fold(name), id);
      }
    }
    return {
      environment,
      api: clientOf(loaded.jobId),
      idOf: (formName) => (formName === null ? null : (ids.get(fold(formName)) ?? null)),
      added: addedValues,
      onWriting: setAddingValue,
      onAdded: (name, value, record) => {
        if (!isCurrent(own)) return;
        const id = record.dataLookupId;
        const options = lookupOptions(lookupValues(record).map((item) => [item]));
        requested.current.set(id, Promise.resolve(options));
        setLookups((current) => new Map(current).set(id, { kind: "read", options }));
        setState((current) => (current.kind === "ready" && current.review ? { ...current, review: { ...current.review, lookups: new Map(current.review.lookups).set(String(id), options) } } : current));
        // A value that now fits closes its misfit, and the review keeps that decision as it was. It gets the new options too.
        const withOptions = <Control extends { kind: string }>(control: Control) => (control.kind === "options" ? { ...control, options } : control);
        setRegistry((current) =>
          new Map(
            [...current].map(([key, item]) => {
              const { decision } = item;
              if (decision.formName === null || ids.get(fold(decision.formName)) !== id) return [key, item];
              return [key, { ...item, decision: { ...decision, control: withOptions(decision.control), parts: decision.parts.map((part) => ({ ...part, control: withOptions(part.control) })) } }];
            }),
          ),
        );
        setSources((current) => current.map((source) => (source.id === `ingest-lookup-${id}` ? { ...source, readAt: new Date().toISOString(), size: { rows: options.length } } : source)));
        setAddedValues((current) => new Map(current).set(id, [...(current.get(id) ?? []), value]));
        answer(name, value);
        setSent(null);
      },
    };
  }, [loaded, session, environment, clientOf, addedValues, isCurrent, answer]);

  // A new submission starts with no added value.
  const clearAdded = useCallback(() => setAddedValues(new Map()), []);
  return { lookupWrite, addingValue, clearAdded };
}
