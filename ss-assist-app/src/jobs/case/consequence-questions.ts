import type { ConsequencesView } from "./useConsequences";

// The questions of the consequences block with their numbers. An answered question keeps its number, also when the person
// changes the answer. A new question gets the next number. answered has the answers in the order of the numbers.
export function numberedQuestions({ consequences, answers, questionOrder }: Extract<ConsequencesView, { kind: "ready" }>): { number: (field: string) => number; answered: [string, string][] } {
  const fresh = consequences.questions.map((item) => item.field).filter((field) => !questionOrder.includes(field));
  const number = (field: string) => (questionOrder.includes(field) ? questionOrder.indexOf(field) + 1 : questionOrder.length + fresh.indexOf(field) + 1);
  return { number, answered: [...answers].sort(([a], [b]) => number(a) - number(b)) };
}
