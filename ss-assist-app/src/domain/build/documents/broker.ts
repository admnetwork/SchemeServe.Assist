import type { Row } from "./layout";
import { plainOf } from "./words";

// The broker in a document. The answers of the case give the name and the reference that the broker uses. The account of the broker in
// SchemeServe has its own name and its own reference, and they can be different. So a document prints the answer when the build asks for it.

export type BrokerFact = "broker" | "broker-reference";
const LABELS: Readonly<Record<BrokerFact, ReadonlySet<string>>> = {
  broker: new Set(["Broker", "Broker name", "Name of broker", "Broker firm name", "Broker company name"].map(plainOf)),
  "broker-reference": new Set(["Broker reference", "Broker ref", "Broker's reference", "Broker's own reference", "Broker reference number"].map(plainOf)),
};
const ACCOUNT_ROWS: readonly { fact: BrokerFact; label: string; whenAsked: string }[] = [
  { fact: "broker", label: "Broker", whenAsked: "Broker account name" },
  { fact: "broker-reference", label: "Broker account reference", whenAsked: "Broker account reference" },
];

// The fact that a question asks for, or null. A tick or a column of a table does not give it.
export function brokerFactOf({ label, value }: Row): BrokerFact | null {
  if (value.kind !== "answer" || value.table !== null || ["YesNo", "YesNoDropDown", "CheckBox"].includes(value.controlType)) return null;
  const plain = plainOf(label);
  return LABELS.broker.has(plain) ? "broker" : LABELS["broker-reference"].has(plain) ? "broker-reference" : null;
}

// answers has the questions of the document about the broker. account has the facts of the account. A fact is off when a question asks for
// it, and the person can switch it on.
export function brokerRows(rows: readonly Row[]): { answers: Row[]; account: Row[] } {
  const answers = rows.filter((row) => brokerFactOf(row) !== null);
  const asked = new Set(answers.map(brokerFactOf));
  return { answers, account: ACCOUNT_ROWS.map(({ fact, label, whenAsked }) => ({ value: { kind: "case", item: fact }, ...(asked.has(fact) ? { label: whenAsked, isOff: true } : { label }) })) };
}
