import { useCallback, useMemo, useState } from "react";
import { acturisResult, type ActurisReference, type ActurisResult } from "../../domain/build/acturis-result";
import { NO_CHOICES, type BuildChoices } from "../../domain/build/choices";
import type { ActurisSource } from "../../domain/build/units";

// The choices of the person for one workbook, and the result of the build for them (slice 11 Task 25). Each change of the
// choices makes the build again. The choices stay in React state only, and a new workbook starts with no choice.

export type ActurisBuildState = {
  choices: BuildChoices;
  change: (edit: (choices: BuildChoices) => BuildChoices) => void;
  // The result with no choice. The view reads the rows that failed from it, so that a row stays in the list after the
  // person marks it as not built.
  defaults: ActurisResult | undefined;
  // Undefined with no source, and when the build stopped.
  result: ActurisResult | undefined;
  // True when the build stopped because of a fault of Assist.
  stopped: boolean;
};

export function useActurisBuild(source: ActurisSource | undefined, reference?: ActurisReference): ActurisBuildState {
  const [state, setState] = useState({ source, choices: NO_CHOICES });
  const choices = state.source === source ? state.choices : NO_CHOICES;
  const defaults = useMemo(() => resultOf(source, NO_CHOICES, reference), [source, reference]);
  const result = useMemo(() => (choices === NO_CHOICES ? defaults : resultOf(source, choices, reference)), [source, choices, reference, defaults]);
  const change = useCallback((edit: (choices: BuildChoices) => BuildChoices) => setState((old) => ({ source, choices: edit(old.source === source ? old.choices : NO_CHOICES) })), [source]);
  return { choices, change, defaults, result, stopped: source !== undefined && result === undefined };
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
