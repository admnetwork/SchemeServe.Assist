// What the start-to-end run of "Build from a specification" reads from the page (steps.ts). readPage runs in the page, so it uses nothing
// from outside itself. A button, a list, and a field have their place in the document, so that the run can use exactly that one.

export type PageButton = { index: number; name: string; isOff: boolean };
// - group: one question for more than one rule. pair: two rules to compare. item: one rule or one text.
// - levelAt: the place of the list with the authority levels, when no level is chosen.
export type PageDecision = { kind: "group" | "pair" | "item"; key: string; text: string; buttons: PageButton[]; levelAt: number | null };
export type PageState = {
  text: string;
  buttons: PageButton[];
  // The titles of the sections that need a reason, each with its field and its button.
  leftSections: { title: string; fieldAt: number; button: PageButton }[];
  decisions: PageDecision[];
  // The reasons that block the import.
  blocks: string[];
  headings: string[];
  // The rows of the result of the import, and the reads that differ.
  results: string[];
  differs: number;
};

export function readPage(): PageState {
  const clean = (text: string | null | undefined) => (text ?? "").replace(/\s+/g, " ").trim();
  const nameOf = (element: Element) => clean(element.getAttribute("aria-label") ?? element.textContent);
  const isShown = (element: Element) => element.closest("[hidden], [inert], [aria-hidden='true']") === null;
  const allButtons = [...document.querySelectorAll("button")];
  const allSelects = [...document.querySelectorAll("select")];
  const allInputs = [...document.querySelectorAll("input")];
  const buttonOf = (one: HTMLButtonElement): PageButton => ({ index: allButtons.indexOf(one), name: nameOf(one), isOff: one.disabled });
  const buttonsIn = (box: ParentNode) => [...box.querySelectorAll("button")].filter(isShown).map(buttonOf);
  const levelIn = (box: ParentNode) => {
    const list = [...box.querySelectorAll("select")].find((one) => nameOf(one).startsWith("Authority level") && one.value === "");
    return list === undefined ? null : allSelects.indexOf(list);
  };
  const shown = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)].filter(isShown);
  const groups = shown(".rule-group--open[data-group]").map((box) => ({ kind: "group" as const, key: box.dataset.group ?? "", text: clean(box.querySelector("[data-group-title]")?.textContent), buttons: buttonsIn(box), levelAt: levelIn(box) }));
  const pairs = shown(".rule-pair__choice")
    .filter((box) => box.querySelector('[aria-pressed="true"]') === null)
    .map((box) => ({ kind: "pair" as const, key: buttonsIn(box).map(({ name }) => name).join(" | "), text: clean(box.textContent), buttons: buttonsIn(box), levelAt: null }));
  // The question of a pair is not at its two rules, so an open rule can have no question of its own.
  const items = shown("[data-rule]")
    .filter((box) => ["Needs a decision", "Not built"].includes(clean(box.querySelector(".mapping-pill")?.textContent)) && box.closest(".rule-pair")?.querySelector(".rule-pair__choice:not(:has([aria-pressed='true']))") == null)
    .map((box) => ({ kind: "item" as const, key: box.dataset.rule ?? "", text: clean(`${box.querySelector("[data-rule-name]")?.textContent ?? ""} ${[...box.querySelectorAll(".rule-question")].map((one) => one.textContent).join(" ")}`), buttons: buttonsIn(box), levelAt: levelIn(box) }));
  const listed = (label: string) => shown(`[aria-label="${label}"] > li`).map((one) => clean(one.textContent));
  return {
    text: typeof document.body.innerText === "string" ? document.body.innerText : clean(document.body.textContent),
    buttons: buttonsIn(document),
    leftSections: shown('input[aria-label^="Reason not to build "]').flatMap((field) => {
      const button = field.closest("form")?.querySelector("button");
      return button ? [{ title: nameOf(field).slice("Reason not to build ".length), fieldAt: allInputs.indexOf(field as HTMLInputElement), button: buttonOf(button) }] : [];
    }),
    decisions: [...groups, ...pairs, ...items],
    blocks: listed("Reasons that block the import"),
    headings: shown("h1, h2, h3").map((one) => clean(one.textContent)),
    results: listed("Result"),
    differs: shown('table[aria-label="Read-back"] td').filter((cell) => clean(cell.textContent) === "Differs").length,
  };
}
