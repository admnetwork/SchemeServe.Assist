import type { ActurisBuild } from "./acturis-build";

// The CheckBoxes that a person sees with the same text in one place (slice 11 Task 25). The text of a CheckBox is the answer
// (type-multiple-answers), and two questions can have the same answer, such as "None". The person then cannot tell the
// CheckBoxes apart. A CheckBox that is off for each quote type is not seen, so it does not count.

// place is the title of the page. unitIds holds the question of each CheckBox.
export type RepeatedText = { place: string; text: string; unitIds: string[] };

export function repeatedTexts({ set, items }: Pick<ActurisBuild, "set" | "items">): RepeatedText[] {
  const unitOf = new Map(items.map((item) => [JSON.stringify([item.pageId, item.multiPage ?? null, item.formName]), item.unitIds[0]]));
  return set.questionPages.flatMap((page) => {
    const controls = page.questions.flatMap((question) => [{ within: null as string | null, control: question }, ...question.columns.map((control) => ({ within: question.formName, control }))]);
    const byText = new Map<string, RepeatedText>();
    for (const { within, control } of controls) {
      const unitId = unitOf.get(JSON.stringify([page.questionPageId, within, control.formName]));
      const text = control.text ?? "";
      if (control.controlType !== "CheckBox" || unitId === undefined || !(control.showOnFirstPremiumQuote || control.showOnMtaQuote || control.showOnRenewalQuote)) continue;
      const found = byText.get(text.toLowerCase()) ?? { place: page.pageTitle ?? "", text, unitIds: [] };
      found.unitIds.push(unitId);
      byText.set(text.toLowerCase(), found);
    }
    return [...byText.values()].filter((item) => item.unitIds.length > 1);
  });
}
