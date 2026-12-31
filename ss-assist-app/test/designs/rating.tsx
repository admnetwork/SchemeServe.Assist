import { fireEvent, screen, within } from "@testing-library/dom";
import { useState } from "react";
import { useRatingEdits } from "../../src/jobs/build/useRatingEdits";
import { RatingEditor } from "../../src/ui/build/RatingEditor";
import { amountsSet, amountsSpec } from "../rating-amounts";
import { boats, boatSet, garage, garageSet } from "../rating-fixed";
import { kennelSet, kennelSpecOthers } from "../rating-kennel";
import type { BoardState } from "./board";

// The editor of the rating items (slice 12 Part B Task 20b). The board shows it alone. RatesInBuild in spec-rules.ts shows it in a build. The scheme, the names, and the rates are made up.

// Two levels, so the editor asks for one.
const RULES = { levels: [4, 7] };

function Editor() {
  const [read] = useState(() => ({ ...kennelSpecOthers(), noPrice: [{ name: "Liability", chosenBy: [{ question: "MP_Alarm", answer: "Monitored" }] }] }));
  const [set] = useState(kennelSet);
  return (
    <section className="export-card" aria-label="Rating">
      <RatingEditor job={useRatingEdits({ read, set, rules: RULES })} ruleOf={({ item }) => (item.id === "dogs" ? "Refer more than 50 dogs" : undefined)} />
    </section>
  );
}

function BoatEditor() {
  const [read] = useState(() => boats().spec);
  const [set] = useState(boatSet);
  return (
    <section className="export-card" aria-label="Rating">
      <RatingEditor job={useRatingEdits({ read, set, rules: { levels: [7] } })} />
    </section>
  );
}

const NOT_USED = {
  "- Breakdown": "- Breakdown costs £48 for the policy in Wales",
  "- A policy": "- A policy has a fee of £30 unless we agree another one",
  "- The smallest": "- The smallest premium of a policy is £100 before key cover",
};

function GarageEditor() {
  const [read] = useState(() => garage(garageSet(), null, NOT_USED).spec);
  const [set] = useState(garageSet);
  return (
    <section className="export-card" aria-label="Rating">
      <RatingEditor job={useRatingEdits({ read, set, rules: { levels: [7] } })} />
    </section>
  );
}

const IDLE = { "- Breakdown": "- Breakdown costs £48 for the policy. The limit is £8,000 for any one tow" };

function IdleEditor() {
  const [read] = useState(() => garage(garageSet(), null, IDLE).spec);
  const [set] = useState(garageSet);
  return (
    <section className="export-card" aria-label="Rating">
      <RatingEditor job={useRatingEdits({ read, set, rules: { levels: [7] } })} />
    </section>
  );
}

function AmountsEditor() {
  const [read] = useState(amountsSpec);
  const [set] = useState(amountsSet);
  return (
    <section className="export-card" aria-label="Rating">
      <RatingEditor job={useRatingEdits({ read, set, rules: { levels: [7] } })} />
    </section>
  );
}

function cellOf(table: string, row: string, column: string): HTMLElement {
  const rows = within(screen.getByRole("grid", { name: table })).getAllByRole("row");
  const cell = rows.find((one) => one.querySelector('[data-column="name"]')?.textContent === row)?.querySelector<HTMLElement>(`[data-column="${column}"]`);
  if (!cell) throw new Error(`No cell ${column} of ${row} in ${table}.`);
  return cell;
}

export async function change(table: string, row: string, column: string, text: string) {
  fireEvent.doubleClick(cellOf(table, row, column));
  const box = await within(cellOf(table, row, column)).findByRole("textbox");
  fireEvent.change(box, { target: { value: text } });
  fireEvent.keyDown(box, { key: "Enter" });
  await within(cellOf(table, row, column)).findByText(text);
}

const open = async () => {
  await screen.findByRole("region", { name: "Rating" });
};
const base = { environment: "dev", like: "E10", at: "2026-12-31T09:00:00Z", answers: {}, view: () => <Editor /> } as const;

const LIGHT: Record<string, BoardState> = {
  // As the read gave it, with its open decisions.
  Rating: { ...base, steps: [open] },
  // The options that the rate table does not name. Each one refers, and the person gave one of them the rate of another row.
  RatingNoRate: {
    ...base,
    view: () => <BoatEditor />,
    steps: [open, async () => void fireEvent.change(await screen.findByRole("combobox", { name: "Rate for Houseboat" }), { target: { value: "0" } })],
  },
  // The texts with words that the rating does not use. One answer is for all of them.
  RatingLeftTexts: { ...base, view: () => <GarageEditor />, steps: [open] },
  // The texts that change no price, before and after the answer.
  RatingIdle: { ...base, view: () => <IdleEditor />, steps: [open] },
  RatingIdleAnswered: { ...base, view: () => <IdleEditor />, steps: [open, async () => void fireEvent.click(await screen.findByRole("button", { name: "They change no price" }))] },
  // The amount of each price: with one amount that the person changed, and after the answer.
  RatingAmounts: {
    ...base,
    view: () => <AmountsEditor />,
    steps: [open, async () => void fireEvent.change(await screen.findByRole("combobox", { name: "Amount of Hay" }), { target: { value: "AllHay" } })],
  },
  RatingAmountsAnswered: { ...base, view: () => <AmountsEditor />, steps: [open, async () => void fireEvent.click(await screen.findByRole("button", { name: "These amounts are correct" }))] },
  // In a narrow window: one changed rate, and a cell with a text that is not a rate.
  RatingEdit: {
    ...base,
    like: "E18b",
    steps: [
      open,
      () => change("Kennel buildings", "Brick", "value", "1.30"),
      async () => {
        fireEvent.doubleClick(cellOf("Kennel buildings", "Timber", "value"));
        const box = await within(cellOf("Kennel buildings", "Timber", "value")).findByRole("textbox");
        fireEvent.change(box, { target: { value: "2.4o" } });
        fireEvent.keyDown(box, { key: "Enter" });
        await screen.findByRole("alert");
      },
    ],
  },
};

// Each board in the dark theme too.
export const RATING_BOARDS: Record<string, BoardState> = { ...LIGHT, ...Object.fromEntries(Object.entries(LIGHT).map(([name, board]) => [`${name}Dark`, { ...board, theme: "dark" as const }])) };
