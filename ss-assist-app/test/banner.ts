// Finds a banner by its whole text. A banner puts its first sentence and the rest in two elements.
const flat = (text: string) => text.replace(/\s+/g, " ").trim();

/** Gives a matcher for `findByText`. `kind` is the kind of the banner, such as "all-done". */
export const inBanner =
  (text: string | RegExp, kind?: string) =>
  (_content: string, element: Element | null): boolean => {
    if (!element?.classList.contains("banner")) return false;
    const shown = flat(element.textContent ?? "");
    return (typeof text === "string" ? shown === flat(text) : text.test(shown)) && (kind === undefined || element.classList.contains(`banner--${kind}`));
  };
