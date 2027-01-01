// What the start-to-end run of "Build from a specification" reads from the page (steps.ts). readPage runs in the page, so it uses nothing
// from outside itself. A button, a list, and a field have their place in the document, so that the run can use exactly that one.

// isToggle: the button opens or closes a part of the page, so it is no answer. isOpen: that part is open. isPart: the part is a page of the
// build or a full card. The rating has buttons with the class of a card that open nothing, such as the one that removes all changes.
export type PageButton = { index: number; name: string; isOff: boolean; isToggle: boolean; isOpen: boolean; isPart?: true };
// isOff: the person cannot change it, such as a step that the import needs.
export type PageSwitch = { index: number; name: string; isOn: boolean; isOff: boolean };
// A suggested question that the person did not accept. asks: the question of the build that can be the same, or null. sections: the sections of
// the specification that need it.
export type PageSuggestion = { text: string; asks: string | null; sections: string[]; button: PageButton };
// A question that covers the page. The rest of the page waits for its answer.
export type PageDialog = { title: string; lines: string[]; buttons: PageButton[] };
// Two or more questions that sections built with the same words, or nearly the same. words: what the specification says. isOpen: no answer yet.
export type PagePair = { text: string; words: string[]; isOpen: boolean; keepBoth: PageButton | null };
// - group: one question for more than one rule. pair: two rules to compare. item: one rule or one text.
// - question: the suggested question that comes from the text, when its form is open. It can be in the build already.
// - losesPriceOf: the page can only leave out this table for the decision, and the table gives the price of a cover.
// - list: the first list with no value, such as the authority levels or the endorsements, with its place, its values, and the text of each value.
// - group: the group that has the actions of an item. hasDecline: a rule of a group declines.
// - rules: the rules of a group with their text, or the rule of an item. form: the open form for a question that the person writes for them.
// - sides: the two rules of a pair, each with its button and its quotes.
// - quotes: the quoted words of each text of an item. against: the other texts that do not agree with its rule.
// - matchesNone: the page says that no endorsement of the list matches the text.
// - isRating: a decision of the rating.
// - wording: the open form for the wording of an endorsement. entries: each text of one question about more than one text.
export type PageWording = { identifier: { at: number; value: string }; title: { at: number; value: string }; textAt: number };
// does: what the text asks for. fact: what no question asks, in the words of Assist. check: the box of the rule in the open form.
// isStillUntested: Assist read the text again with the question of the build, and a part has no question.
export type PageRule = { name: string; quote: string; does: "declines" | "refers" | "other"; fact: string; isDecided: boolean; isStillUntested?: true; check?: { at: number; isOn: boolean } };
// problem: why the build cannot have the question, or "".
export type PageForm = { textAt: number; typeAt: number; placeAt: number; places: string[]; send: PageButton; problem: string };
export type PageDecision = { kind: "group" | "pair" | "item"; key: string; text: string; buttons: PageButton[]; question: string | null; losesPriceOf?: string; isRating?: true; group?: string; hasDecline?: boolean; matchesNone?: boolean; against?: string[]; quotes?: string; wording?: PageWording; entries?: string[]; rules?: PageRule[]; form?: PageForm; sides?: { button: string; quotes: string }[]; list: { at: number; name: string; values: string[]; texts?: string[] } | null };
// An item of the mapping review with no target. radios are its choices, and index is the place of each one in the document.
export type PageMapping = { name: string; radios: { index: number; name: string; isOn: boolean }[]; list: PageDecision["list"] };
// What the page shows as open, missing, or limited, by the title of its part.
export type OpenPoint = { place: string; text: string };
export type PageState = {
  text: string;
  buttons: PageButton[];
  switches: PageSwitch[];
  suggestions: PageSuggestion[];
  dialog: PageDialog | null;
  pairs: PagePair[];
  // One button that keeps both for each open pair.
  keepAllPairs: PageButton | null;
  // The titles of the sections that need a reason. fieldAt is null while the form is closed, and the button then opens it.
  leftSections: { title: string; fieldAt: number | null; button: PageButton }[];
  // What the page says about the check of the rules against the whole specification.
  oppositeCheck: string | null;
  decisions: PageDecision[];
  // The rules that the page shows as built.
  builtRules: { name: string; quotes: string }[];
  // The questions that a rule or a price uses and that stay optional, each with the reason of the page.
  stayOptional: string[];
  // The number of sections and characters of the specification, from its own line. The text of the page can join it to the number before it.
  size: string;
  // The questions that not each client must answer, each with its choices. notes has the rules that read it. The page wants one choice for each.
  settings: { text: string; notes: string[]; choices: { index: number; name: string; isOn: boolean }[] }[];
  // The reasons that block the import.
  blocks: string[];
  headings: string[];
  // The rows of the result of the import, and the reads that differ.
  results: string[];
  // The rows of the result that are not done. A state that the script does not know counts as not done.
  unfinished: string[];
  differs: string[];
  // The decisions of the rating, and the authority level of the covers with no price.
  ratings: PageDecision[];
  // Each example case of the rating, with its price and what the page says about it.
  examples: { name: string; price: string; notes: string[] }[];
  // Each cover with no price, with what a case with it does.
  noPrice: string[];
  // Each cell of the rating that refers, with its switch when it has one.
  referCells: string[];
  // Each option that a rate table does not name, with what a case with it does.
  noRateOptions: string[];
  // The items of the rules that the bundle does not have, from the last look before the import.
  rulesLeftOut: OpenPoint[];
  // The questions, the rules, and the rates of the build. A closed list gives nothing.
  builtParts: { title: string; lines: string[] }[];
  // The parts of the specification that the rating does not have, each with its reason and its text in the specification.
  notInRating: string[];
  // The sections that the page plan puts on no page, each with its reason.
  onNoPage: string[];
  mappings: PageMapping[];
  openPoints: OpenPoint[];
};

export function readPage(): PageState {
  const clean = (text: string | null | undefined) => (text ?? "").replace(/\s+/g, " ").trim();
  const nameOf = (element: Element) => clean(element.getAttribute("aria-label") ?? element.textContent);
  const isShown = (element: Element) => element.closest("[hidden], [inert], [aria-hidden='true']") === null;
  const allButtons = [...document.querySelectorAll("button")];
  const allSelects = [...document.querySelectorAll("select")];
  const allInputs = [...document.querySelectorAll("input")];
  const buttonOf = (one: HTMLButtonElement): PageButton => ({ index: allButtons.indexOf(one), name: nameOf(one), isOff: one.disabled, isToggle: one.hasAttribute("aria-expanded"), isOpen: one.getAttribute("aria-expanded") === "true", ...(one.matches("[data-page][aria-expanded], .export-card__toggle[aria-expanded]") ? { isPart: true as const } : {}) });
  // The form for a new question is apart. Its button and its lists are no answer to the decision.
  const FORM = 'form[aria-label^="New question: "]';
  const buttonsIn = (box: ParentNode) => [...box.querySelectorAll("button")].filter((one) => isShown(one) && one.closest(FORM) === null).map(buttonOf);
  const listIn = (box: ParentNode) => {
    const list = [...box.querySelectorAll("select")].find((one) => one.value === "" && one.closest(FORM) === null);
    return list === undefined ? null : { at: allSelects.indexOf(list), name: nameOf(list), values: [...list.options].filter((one) => !one.disabled && one.value !== "").map((one) => one.value), texts: [...list.options].filter((one) => !one.disabled && one.value !== "").map((one) => clean(one.textContent)) };
  };
  const shown = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)].filter(isShown);
  const questionIn = (box: Element) => {
    if (clean(box.textContent).includes("No suggested question comes from this text.")) return null;
    const list = [...box.querySelectorAll("select")].find((one) => nameOf(one).startsWith("Question"));
    return clean(list?.selectedOptions[0]?.textContent) || null;
  };
  const wordingIn = (box: Element) => {
    const [text] = [...box.querySelectorAll<HTMLTextAreaElement>('textarea[name="text"]')].filter(isShown);
    const [identifier, title] = ["identifier", "title"].map((name) => text?.closest("form")?.querySelector<HTMLInputElement>(`input[name="${name}"]`));
    if (text === undefined || !identifier || !title) return undefined;
    const placeOf = (field: HTMLInputElement) => ({ at: allInputs.indexOf(field), value: field.value });
    return { identifier: placeOf(identifier), title: placeOf(title), textAt: [...document.querySelectorAll("textarea")].indexOf(text) };
  };
  const formIn = (box: Element): PageForm | undefined => {
    const form = box.querySelector(FORM);
    const text = form?.querySelector<HTMLInputElement>("input:not([type])");
    const [type, place] = [...(form?.querySelectorAll("select") ?? [])];
    const send = form?.querySelector<HTMLButtonElement>('button[type="submit"]');
    if (!form || !text || !type || !place || !send) return undefined;
    return { textAt: allInputs.indexOf(text), typeAt: allSelects.indexOf(type), placeAt: allSelects.indexOf(place), places: [...place.options].filter((one) => !one.disabled && one.value !== "").map((one) => one.value), send: buttonOf(send), problem: clean(form.querySelector('[role="alert"]')?.textContent) };
  };
  const quoteIn = (box: Element | null | undefined) => clean(box?.querySelector(".rule-sources__words")?.textContent).replace(/^“|”\.?$/g, "");
  const factIn = (box: Element) => [...box.querySelectorAll(".assist-says__text")].map((one) => clean(one.textContent)).join(" ");
  const stillUntested = (box: Element) => ([...box.querySelectorAll(".compare__note")].some((one) => /^Assist read the text again with the question ".*" of the build\./.test(clean(one.textContent))) ? { isStillUntested: true as const } : {});
  // The lines of a group, one for each rule. The names of the boxes in the form can have a cut, or a place at their end.
  const rulesIn = (box: Element): PageRule[] => {
    const checks = [...box.querySelectorAll<HTMLInputElement>(`${FORM} input[type="checkbox"]`)].map((one) => ({ at: allInputs.indexOf(one), isOn: one.checked, name: clean(one.labels?.[0]?.textContent) }));
    return [...box.querySelectorAll("li[data-member]")].flatMap((line) => [...line.querySelectorAll(":scope > div")].filter((one) => one.querySelector(".rule-lines__name") !== null).map((one): PageRule => {
      const name = clean(one.querySelector(".rule-lines__name")?.textContent);
      const own = clean([...one.childNodes].filter((node) => node.nodeType === 3).map((node) => node.textContent).join(" "));
      const [declines, refers] = [own.startsWith("The text declines the case."), own.startsWith("The text asks for a referral.")];
      const at = checks.findIndex((check) => check.name === name || check.name.startsWith(`${name} (`) || (check.name.includes("…") && name.startsWith(check.name.slice(0, check.name.indexOf("…")))));
      const [check] = at === -1 ? [] : checks.splice(at, 1);
      return {
        name,
        quote: quoteIn(one) || quoteIn(line) || name,
        does: declines || name.startsWith("Declines ") ? "declines" : refers || name.startsWith("Refers ") ? "refers" : "other",
        fact: factIn(line),
        isDecided: own.replace(/^The text (declines the case|asks for a referral|adds an endorsement|gives no action)\./, "").trim() !== "",
        ...stillUntested(line),
        ...(check === undefined ? {} : { check: { at: check.at, isOn: check.isOn } }),
      };
    }));
  };
  // The texts of the specification that do not agree with the rule, each with its section, and the rule that such a text gave.
  const againstIn = (box: Element) => {
    const lines = [...box.querySelectorAll(".rule-question, .compare__note")].map((one) => clean(one.textContent)).filter((one) => /^(Another text of the specification gives another |The other text also gives a rule: |A wider rule covers the rule of the other text: )/.test(one));
    return lines.length === 0 ? {} : { against: lines };
  };
  const quotesIn = (box: Element) => {
    const own = [...box.querySelectorAll(".rule-sources__words")].map((one) => clean(one.textContent).replace(/\.$/, ""));
    return own.length > 0 ? own.join(" ") : `“${ruleIn(box).quote}”`;
  };
  // An item with no condition does not say what its text does, so the words of the text say it.
  const ruleIn = (box: Element): PageRule => {
    const name = clean(box.querySelector("[data-rule-name]")?.textContent);
    const hasWords = /^(Refers|Declines|Adds|Removes|Warns|Endorsement) /.test(name);
    const lead = [...box.querySelectorAll(".compare__note")].map((one) => clean(one.textContent)).filter((one) => one.startsWith("Above the list: ")).join(" ");
    const isDecline = hasWords ? name.startsWith("Declines ") : /\b(declin(e|es|ed)|refus(e|es|ed)|reject(s|ed)?|unacceptable|(not|never) (be )?(accept|insur|cover|quot)\w*)\b/i.test(`${name} ${lead}`);
    // The rules of one text show its words one time, above them.
    const above = /^“(.+)”\. /.exec(clean(box.closest(".rule-pair")?.querySelector(":scope > .rule-question")?.textContent))?.[1];
    return { name, quote: quoteIn(box) || above || name, does: isDecline ? "declines" : name.startsWith("Refers ") ? "refers" : "other", fact: factIn(box), isDecided: false, ...stillUntested(box) };
  };
  const groups = shown(".rule-group--open[data-group]").map((box) => ({ kind: "group" as const, key: box.dataset.group ?? "", text: clean(box.querySelector("[data-group-title]")?.textContent), buttons: buttonsIn(box), question: null, hasDecline: [...box.querySelectorAll(".rule-lines__name, [data-rule-name]")].some((one) => clean(one.textContent).startsWith("Declines ")) || rulesIn(box).some(({ does }) => does === "declines"), rules: rulesIn(box), form: formIn(box), list: listIn(box) }));
  const pairs = shown(".rule-pair__choice")
    .filter((box) => box.querySelector('[aria-pressed="true"]') === null)
    .map((box) => ({ kind: "pair" as const, key: buttonsIn(box).map(({ name }) => name).join(" | "), text: clean(box.textContent), buttons: buttonsIn(box), question: null, sides: [...box.querySelectorAll(".rule-pair__keep")].map((one) => ({ button: nameOf(one), quotes: clean(one.parentElement?.querySelector(".compare__note")?.textContent) })), list: null }));
  // The question of a pair is not at its two rules, so an open rule can have no question of its own.
  const items = shown("[data-rule]")
    .filter((box) => ["Needs a decision", "Not built"].includes(clean(box.querySelector(".mapping-pill")?.textContent)) && box.closest(".rule-pair")?.querySelector(".rule-pair__choice:not(:has([aria-pressed='true']))") == null)
    .map((box) => ({ kind: "item" as const, key: box.dataset.rule ?? "", text: clean(`${box.querySelector("[data-rule-name]")?.textContent ?? ""} ${[...box.querySelectorAll(".rule-question")].map((one) => one.textContent).join(" ")}`), buttons: buttonsIn(box), question: questionIn(box), group: box.closest<HTMLElement>("[data-group]")?.dataset.group, ...againstIn(box), matchesNone: [...box.querySelectorAll(".compare__note")].some((one) => clean(one.textContent).startsWith("No endorsement in the list matches the words of this text")), quotes: quotesIn(box), wording: wordingIn(box), rules: [ruleIn(box)], form: formIn(box), list: listIn(box) }));
  const leaveOuts = shown(".rating-editor button").filter((one) => /^Leave out /.test(nameOf(one))) as HTMLButtonElement[];
  const ratingDecisions = shown(".rating-decisions > ul > li").map((box) => {
    const own = buttonsIn(box);
    // A value that only a person knows has no answer here. The page can then only leave out the full item, in the table of the item.
    const place = clean(box.querySelector("strong")?.textContent);
    const outs = leaveOuts.filter((one) => place === nameOf(one).slice("Leave out ".length) || place.startsWith(`${nameOf(one).slice("Leave out ".length)}, `)).sort((a, b) => nameOf(b).length - nameOf(a).length);
    // The page says that the price is or can be wrong with such an answer, and no text supports it. So the run needs the other way.
    const isStuck = own.length > 0 && own.every(({ name }) => name.startsWith("Go to ") || /^Use (a percentage|percentages) of the premium$/.test(name));
    const text = clean(box.querySelector("span")?.textContent);
    const [out] = isStuck ? outs : [];
    // The head of the values says if they are a price of a cover, or a percentage on the premium.
    const isPrice = [...(out?.closest("section")?.querySelectorAll("th") ?? [])].some((head) => /^(Rate for each |Percentage of the sum insured$|Premium in pounds( for each one)?$)/.test(clean(head.textContent)));
    // One question can have a list of texts, and a text can have a list of notes.
    const entries = [...box.querySelectorAll(":scope > ul > li")].flatMap((one) => {
      const line = clean(one.querySelector("span")?.textContent);
      const notes = [...one.querySelectorAll(":scope > ul > li")].map((note) => `${line}: ${clean(note.textContent)}`);
      return notes.length > 0 ? notes : [line];
    });
    // An item that goes out loses its text on the page, so the choice keeps it. A table can have the rows of more than one item.
    const item = out === undefined ? "" : nameOf(out).slice("Leave out ".length);
    const table = out?.closest("section");
    const at = [...(table?.querySelectorAll("thead th") ?? [])].findIndex((head) => clean(head.textContent) === "In the specification");
    const words = at === -1 ? [] : [...new Set([...table!.querySelectorAll("tbody tr")].filter((row) => clean(table!.getAttribute("aria-label")) === item || clean(row.children[0]?.textContent).startsWith(item)).map((row) => clean(row.children[at]?.textContent)).filter((one) => one !== ""))];
    if (words.length > 0) entries.splice(0, entries.length, `${text} <- “${words.join("; ")}”`);
    const lost = out !== undefined && isPrice ? { losesPriceOf: nameOf(out).slice("Leave out ".length) } : {};
    return { kind: "item" as const, key: text, text, buttons: out !== undefined ? [...own, buttonOf(out)] : own, question: null, list: null, isRating: true as const, ...lost, ...(entries.length > 0 ? { entries } : {}) };
  });
  const referralBox = shown("section :is(h3, h4)").find((one) => clean(one.textContent) === "Referrals of the rating")?.closest("section");
  const partsOfReferrals = [...(referralBox?.children ?? [])].filter((one) => one.querySelector(".export-card__label") !== null);
  const levelList = referralBox ? listIn(referralBox) : null;
  const noPriceLevel = levelList === null ? [] : [{ kind: "item" as const, key: "no-price-level", text: "The referrals of the rating have no authority level", buttons: [], question: null, list: { ...levelList, name: "Authority level of these referrals" } }];
  const ratings = [...ratingDecisions, ...noPriceLevel];
  const listed = (label: string) => shown(`[aria-label="${label}"] > li`).map((one) => clean(one.textContent));
  const placeOf = (box: Element) => {
    const part = box.closest("section, [role='region']");
    const id = part?.getAttribute("aria-labelledby")?.split(" ")[0];
    return clean(part?.getAttribute("aria-label") ?? (id ? document.getElementById(id)?.textContent : undefined)) || "The page";
  };
  const short = (text: string | null | undefined) => (clean(text).length > 400 ? `${clean(text).slice(0, 400)} ...` : clean(text));
  const rowText = (box: Element) => short([box.querySelector(".mapping-row__name, .map-row__name")?.textContent, box.querySelector(".mapping-pill, .map-row__end")?.textContent, ...[...box.querySelectorAll(".compare__note, .map-row__text")].map((one) => one.textContent)].filter(Boolean).join(". "));
  // The lists whose title is a sentence above them.
  const labelledLists = shown(".build-limits[aria-labelledby] > li").map((one) => ({ place: clean(document.getElementById(one.parentElement?.getAttribute("aria-labelledby") ?? "")?.textContent).replace(/[:.]$/, ""), text: short(one.textContent) }));
  const LEFT_OUT_LIST = /^(You left out|Assist cannot build) /;
  // The view has the same classes in each part, so a new part of the page needs no change here.
  const openPoints = [
    ...shown(".build-limits[aria-label] > li").map((one) => ({ place: clean(one.parentElement?.getAttribute("aria-label")).replace(/:$/, ""), text: short(one.textContent) })),
    ...labelledLists.filter(({ place }) => !LEFT_OUT_LIST.test(place)),
    ...["Rows with no rule in a table of referrals or declines", "Notes for a full section"].flatMap((place) => shown(`ul[aria-label="${place}"] > li`).map((one) => ({ place, text: short(one.textContent) }))),
    ...shown(".not-covered__row").map((one) => ({ place: "What the build did not cover", text: short(`${clean(one.querySelector("strong")?.textContent)}: ${clean(one.querySelector("p")?.textContent)}`) })),
    ...shown(".document-list > li").map((one) => ({ place: "Items of the documents that Assist did not build", text: short(one.textContent) })),
    ...shown(".mapping-row--choice, .mapping-row--unresolved, .map-row--unresolved").map((one) => ({ place: placeOf(one), text: rowText(one) || short(one.textContent) })),
    ...shown("[role='alert'], .not-finished").map((one) => ({ place: placeOf(one), text: short(one.textContent) })),
  ].filter(({ text }) => text !== "");
  const [dialogBox] = shown('[role="alertdialog"], dialog[open]');
  const pairBox = shown("section :is(h2, h3, h4)").find((one) => clean(one.textContent) === "Questions that can be the same")?.closest("section");
  const samePairs = [...(pairBox?.querySelectorAll(":scope > ul > li") ?? [])].map((one): PagePair => {
    const text = clean([...one.childNodes].filter((node) => node.nodeType === 3).map((node) => node.textContent).join(""));
    return { text, words: [...one.querySelectorAll("p")].map((line) => clean(line.textContent)), isOpen: !/ You kept (both|the ones? .+)\.$/.test(text), keepBoth: buttonsIn(one).find(({ name }) => name === "Keep both") ?? null };
  });
  const labelOf = (one: HTMLInputElement) => clean(one.getAttribute("aria-label") ?? one.labels?.[0]?.textContent);
  const builtRules = shown("[data-rule]").filter((box) => clean(box.querySelector(".mapping-pill")?.textContent) === "Ready to build").map((box) => ({ name: clean(box.querySelector("[data-rule-name]")?.textContent), quotes: quotesIn(box) }));
  const rowsIn = (table: Element) => [...table.querySelectorAll("tbody tr")].map((row) => [...row.querySelectorAll("th, td")].map((cell) => clean(cell.querySelector("input")?.value ?? cell.textContent)).filter((text) => text !== "").join(", "));
  const builtTables = shown('table[aria-label^="Questions of "], table[aria-label^="Columns of "], .rating-editor section[aria-label] table')
    .filter((one) => one.getAttribute("aria-label") !== "Example prices" && one.closest('[aria-label="Example prices"]') === null)
    .map((one) => ({ title: `${one.closest(".rating-editor") === null ? "" : "Rates: "}${nameOf(one)}`, lines: rowsIn(one) }));
  const builtParts = [...builtTables, { title: "Rules and endorsements", lines: builtRules.map(({ name }) => name) }].filter(({ lines }) => lines.length > 0);
  return {
    builtParts,
    ratings,
    // A cover is in a box of its own, and the cells of one item are in one fieldset.
    referCells: partsOfReferrals
      .filter((one) => one.tagName === "FIELDSET")
      .flatMap((box) => [...box.querySelectorAll(":scope > label, :scope > span")].map((one) => {
        const mark = one.querySelector<HTMLInputElement>("input");
        return `${clean(box.querySelector("legend")?.textContent)}: ${mark === null ? clean(one.textContent) : `${labelOf(mark)}, ${mark.checked ? "Assist adds a rule that refers it" : "no rule refers it"}`}`;
      })),
    noRateOptions: shown(".rating-editor fieldset")
      .filter((one) => clean(one.querySelector("legend")?.textContent) === "Options and numbers that the table does not give")
      .flatMap((box) => [...box.querySelectorAll("label")].map((one) => {
        const rate = one.querySelector("select");
        // For the numbers above the last band, the choice has the number in its words.
        const choice = clean(rate?.selectedOptions[0]?.textContent);
        const does = / above /.test(choice) ? `${choice}.` : rate?.value === "refer" ? "A case with it refers." : rate?.value === "none" ? "A case with it gets no loading." : `The person gave it a rate: ${choice}.`;
        return `${clean(box.closest("section")?.getAttribute("aria-label"))}: ${clean(one.querySelector("span")?.textContent)} ${does}`;
      })),
    rulesLeftOut: labelledLists.filter(({ place }) => LEFT_OUT_LIST.test(place)),
    examples: shown('[aria-label="Example prices"] tbody tr').map((row) => {
      const now = row.querySelector('[data-column="now"]');
      return { name: clean(row.querySelector("th")?.textContent), price: clean(now?.querySelector("strong")?.textContent), notes: [...(now?.querySelectorAll("span") ?? [])].map((one) => clean(one.textContent)) };
    }),
    noPrice: partsOfReferrals.filter((one) => one.tagName !== "FIELDSET").map((one) => `${clean(one.querySelector(".export-card__label")?.textContent)}: ${clean(one.querySelector(".compare__note")?.textContent)}`),
    notInRating: shown('[aria-label="Not in the rating"] li').map((one) => [...one.querySelectorAll(":scope > span")].map((part) => clean(part.textContent)).join(" ")),
    onNoPage: shown('[aria-label="Sections with no question"] > li').map((one) => `${clean(one.querySelector(".build-item__name")?.textContent)}: ${clean(one.querySelector(".build-open")?.textContent).replace(/^Assist says\s*/, "")}`),
    mappings: shown("li.map-row--unresolved[data-map-key], li.map-row--choice[data-map-key]")
      .filter((row) => row.querySelector("li[data-map-key]") === null)
      .map((row) => ({ name: nameOf(row), radios: [...row.querySelectorAll<HTMLInputElement>('input[type="radio"]')].filter(isShown).map((one) => ({ index: allInputs.indexOf(one), name: labelOf(one), isOn: one.checked })), list: listIn(row) })),
    openPoints: openPoints.filter((one, at) => openPoints.findIndex(({ place, text }) => place === one.place && text === one.text) === at),
    text: typeof document.body.innerText === "string" ? document.body.innerText : clean(document.body.textContent),
    buttons: buttonsIn(document),
    switches: allInputs.flatMap((one, index) => (one.type === "checkbox" && isShown(one) ? [{ index, name: labelOf(one), isOn: one.checked, isOff: one.disabled }] : [])),
    suggestions: shown("section:has([data-suggestions]) .mapping-list > li").flatMap((row) => {
      const button = buttonsIn(row).find(({ name }) => name.startsWith("Accept: "));
      const notes = [...row.querySelectorAll("p")].map((one) => clean(one.textContent));
      const found = (pattern: RegExp) => [...new Set(notes.flatMap((one) => pattern.exec(one)?.[1] ?? []))];
      return button === undefined ? [] : [{ text: nameOf(row), asks: found(/^The build asks "(.+)"\. Compare /)[0] ?? null, sections: found(/^From the specification, section "(.*)":$/), button }];
    }),
    dialog: dialogBox === undefined ? null : { title: clean(dialogBox.querySelector("h1, h2, h3")?.textContent) || clean(dialogBox.textContent).slice(0, 200), lines: [...dialogBox.querySelectorAll("p")].map((one) => clean(one.textContent)), buttons: buttonsIn(dialogBox) },
    pairs: samePairs,
    keepAllPairs: pairBox == null ? null : (buttonsIn(pairBox).find(({ name }) => name === "Keep both for all") ?? null),
    // The first button of a section opens the form. A page with two or more such sections also has one button for all of them.
    leftSections: [...document.querySelectorAll<HTMLElement>("[data-section][data-problem]")].flatMap((name) => {
      const row = name.closest("li");
      if (row === null || !isShown(row)) return [];
      const field = [...row.querySelectorAll<HTMLInputElement>('input[aria-label^="Reason not to build "]')].find(isShown);
      const button = field === undefined ? [...row.querySelectorAll("button")].find((one) => nameOf(one).startsWith("Do not build: ")) : field.closest("form")?.querySelector("button");
      return button ? [{ title: clean(name.textContent), fieldAt: field === undefined ? null : allInputs.indexOf(field), button: buttonOf(button) }] : [];
    }),
    oppositeCheck: shown(".export-row > .compare__note").map((one) => clean(one.textContent)).find((one) => /^(Assist (now compares|did not compare|compared) .*with the whole specification|The model did not compare \d+ rules? with the whole specification)/.test(one)) ?? null,
    decisions: [...groups, ...pairs, ...items],
    builtRules,
    stayOptional: shown("section h4")
      .filter((one) => clean(one.textContent) === "Questions that a decline, a referral, or a price uses")
      .flatMap((one) => [...(one.closest("section")?.querySelectorAll(":scope > ul > li") ?? [])])
      .map((line) => ({ text: clean(line.querySelector("span")?.textContent).replace(/^Required: /, ""), why: clean(line.querySelector("p")?.textContent) }))
      .flatMap(({ text, why }) => (why.startsWith("Optional") ? [`${text}: ${why}`] : [])),
    size: shown("p, span").flatMap((one) => /^[\d,]+ sections?, [\d,]+ characters/.exec(clean(one.textContent))?.[0] ?? [])[0] ?? "",
    settings: shown("section h5")
      .filter((one) => clean(one.textContent) === "Questions that not each client must answer")
      .flatMap((one) => [...(one.closest("section")?.querySelectorAll(":scope > fieldset") ?? [])])
      .map((one) => ({
        text: clean(one.querySelector("legend")?.textContent),
        notes: [...one.querySelectorAll("p")].map((note) => clean(note.textContent)).filter((note) => note !== ""),
        choices: [...one.querySelectorAll<HTMLInputElement>('input[type="radio"]')].map((radio) => ({ index: allInputs.indexOf(radio), name: labelOf(radio), isOn: radio.checked })),
      })),
    blocks: listed("Reasons that block the import"),
    headings: shown("h1, h2, h3").map((one) => clean(one.textContent)),
    results: listed("Result"),
    unfinished: shown('[aria-label="Result"] > li')
      .filter((row) => !["Done", "Not all moved", "Files to upload", "Left out"].includes(clean(row.querySelector(".mapping-pill")?.textContent)))
      .map((row) => short(row.textContent)),
    differs: shown('table[aria-label="Read-back"] td').filter((cell) => clean(cell.textContent) === "Differs").map((cell) => short(cell.parentElement?.textContent)),
  };
}
