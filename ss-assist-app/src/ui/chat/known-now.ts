import { useCallback } from "react";
import { knownValues } from "../../domain/privacy/known-values";
import { caseSchemeSet } from "../../jobs/case/useCaseQuestions";
import type { OpenSchemeState } from "../../jobs/workspace/page";
import type { CaseWork } from "../../jobs/workspace/useCaseWork";
import type { Ingest } from "../../jobs/submission/useIngest";
import type { KnownCase, KnownForm } from "./useChat";

// The personal data that the page knows, for "Hide personal data".

// The personal data of the open case. The person can write a name of it, also when the chat cannot read the case.
export function useKnownCase(cases: CaseWork["cases"], scheme: OpenSchemeState): () => KnownCase | undefined {
  const caseNow = cases.openCase;
  const setOfCase = scheme.openedSet?.schemeId === caseNow?.record.schemeId ? (scheme.openedSet?.set ?? undefined) : undefined;
  // The scheme of the case opens after the case, so its question set comes later.
  const waitsForSet = caseSchemeSet(caseNow?.record.schemeId, scheme.subject, scheme.status, scheme.openedSet).kind === "wait";
  const readingCase = cases.state.kind === "reading" ? cases.state.caseId : undefined;
  return useCallback((): KnownCase | undefined => {
    if (readingCase !== undefined) return { caseId: readingCase, state: "reading", values: [] };
    if (!caseNow) return undefined;
    const { caseId, client, answers } = caseNow;
    const { name, firstname, surname, detail } = client.kind === "read" ? client : { name: null, firstname: null, surname: null, detail: null };
    // A record with no client id has no client to read. Without the question set, code does not know which answers are an address,
    // a name, or a date of birth.
    const isRead = setOfCase !== undefined && answers.ok && (detail !== null || (client.kind === "not-read" && client.clientId === null));
    return { caseId, state: isRead ? "read" : waitsForSet ? "reading" : "not-read", values: knownValues({ client: detail ?? { name, firstname, surname }, answers: answers.ok ? answers.answers : [], set: setOfCase }) };
  }, [readingCase, caseNow, setOfCase, waitsForSet]);
}

// The answers of the ingest form, for the same reason. A new form with no submission holds nothing before it is ready. A clean copy
// has no answers yet. The person can use the chat while they make it, if no request held the submission.
export function useKnownForm({ state: form, submissionId: formId, answerLists }: Ingest): () => KnownForm | undefined {
  return useCallback((): KnownForm | undefined => {
    if (form.kind === "empty") return undefined;
    const id = formId();
    if (form.kind === "cleaning") return { id, state: "cleaning", values: () => [] };
    if (form.kind === "ready") {
      const { loaded } = form;
      return { id, state: "read", form: loaded, answers: answerLists, values: () => answerLists.flatMap((answers) => knownValues({ answers, set: loaded.set })) };
    }
    return form.submission === null ? undefined : { id, state: form.kind === "failed" ? "not-read" : "reading", values: () => [] };
  }, [form, formId, answerLists]);
}
