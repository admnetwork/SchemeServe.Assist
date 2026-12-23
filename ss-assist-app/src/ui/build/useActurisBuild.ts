import { useCallback, useMemo, useState } from "react";
import { acturisResult, type ActurisReference, type ActurisResult } from "../../domain/build/acturis-result";
import { NO_CHOICES, type BuildChoices } from "../../domain/build/choices";
import type { ActurisSource } from "../../domain/build/units";

// The choices of the person for one workbook, and the result of the build for them (slice 11 Task 25). Each change of the
// choices makes the build again. The choices stay in React state only, and a new workbook starts with no choice.

// When a change makes the build stop, the state gives the choices and the result before that change. Then undo removes the
// change, and another change replaces it.

export type ActurisBuildState = {
  choices: BuildChoices;
  change: (edit: (choices: BuildChoices) => BuildChoices) => void;
  // Removes the change that made the build stop.
  undo: () => void;
  // The result with no choice. The view reads the rows that failed from it, so that a row stays in the list after the
  // person marks it as not built.
  defaults: ActurisResult | undefined;
  // Undefined with no source, and when no build of the source works.
  result: ActurisResult | undefined;
  // True when the last build stopped because of a fault of Assist. The import must then wait, also when result has a value.
  stopped: boolean;
};

// good holds the choices before the last change.
type State = { source: ActurisSource | undefined; choices: BuildChoices; good: BuildChoices };

export function useActurisBuild(source: ActurisSource | undefined, reference?: ActurisReference): ActurisBuildState {
  const [held, setState] = useState<State>({ source, choices: NO_CHOICES, good: NO_CHOICES });
  let state = held;
  if (state.source !== source) {
    // A new workbook, or none. This also lets the old source go.
    state = { source, choices: NO_CHOICES, good: NO_CHOICES };
    setState(state);
  }
  const { choices, good } = state;
  const defaults = useMemo(() => resultOf(source, NO_CHOICES, reference), [source, reference]);
  const last = useMemo(() => (choices === NO_CHOICES ? defaults : resultOf(source, choices, reference)), [source, choices, reference, defaults]);
  const stopped = source !== undefined && last === undefined;
  const before = useMemo(() => (!stopped || good === choices ? undefined : good === NO_CHOICES ? defaults : resultOf(source, good, reference)), [stopped, source, choices, good, reference, defaults]);
  const change = useCallback(
    (edit: (choices: BuildChoices) => BuildChoices) =>
      setState((old) => {
        const from = stopped ? old.good : old.choices;
        return { ...old, choices: edit(from), good: from };
      }),
    [stopped],
  );
  const undo = useCallback(() => setState((old) => ({ ...old, choices: old.good })), []);
  return { choices: stopped ? good : choices, change, undo, defaults, result: stopped ? before : last, stopped };
}

// The build throws only for a fault of its own (mustGet in names.ts). The panel then says so, and the page stays.
function resultOf(source: ActurisSource | undefined, choices: BuildChoices, reference: ActurisReference | undefined): ActurisResult | undefined {
  if (source === undefined) return undefined;
  try {
    return acturisResult({ source, choices, reference });
  } catch {
    return undefined;
  }
}
