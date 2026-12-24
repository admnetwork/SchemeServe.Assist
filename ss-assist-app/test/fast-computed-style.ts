// getByRole asks for the computed style of each element and of its parents, and reads only display and visibility. jsdom
// 30 builds the whole style each time, and that was about half of the time of a UI test (measured 2026-12-24). This setup
// file answers those two from a cache. Every other property, and every case that it does not know, goes to jsdom.
//
// The source of the rules is lib/jsdom/browser/default-stylesheet.css of jsdom 30.1.3. With no style sheet in the page:
// - display depends on the tag, on hidden, open, type, and style, and for a summary on its place in its details.
// - visibility is "visible", unless an element or a parent sets it inline, or a part of a table is hidden.
//
// ASSIST_CHECK_STYLES=1 asks jsdom too, and throws if the two answers differ. Run all UI tests with it after an update of jsdom.

type Win = Window & typeof globalThis;

const HIDDEN_TABLE_PART = /^(colgroup|col|thead|tbody|tfoot|tr)$/;
// These inline values can take the display from a parent, a variable, or another property.
const NOT_LOCAL = /var\(|inherit|unset|revert|\ball\s*:/i;
const check = typeof process !== "undefined" && process.env.ASSIST_CHECK_STYLES === "1";

/** The key of the display of an element, or undefined if jsdom must answer. */
function displayKey(element: Element): string | undefined {
  if (element.hasAttribute("popover")) return undefined;
  const style = element.getAttribute("style");
  if (style !== null && NOT_LOCAL.test(style)) return undefined;
  const parent = element.parentElement;
  if (element.localName === "summary" && parent?.localName === "details") return undefined;
  return JSON.stringify([element.namespaceURI, element.localName, element.getAttribute("hidden"), element.hasAttribute("open"), element.getAttribute("type"), style]);
}

/** True when no element from here to the root can change the visibility. */
function visibleByDefault(element: Element): boolean {
  for (let at: Element | null = element; at !== null; at = at.parentElement) {
    const style = at.getAttribute("style");
    if (style !== null && (/visibility/i.test(style) || NOT_LOCAL.test(style))) return false;
    if (at.hasAttribute("hidden") && HIDDEN_TABLE_PART.test(at.localName)) return false;
  }
  return true;
}

export function installFastComputedStyle(win: Win): void {
  const real = win.getComputedStyle.bind(win);
  const displays = new Map<string, string>();

  const answer = (element: Element, name: string): string | undefined => {
    if (!element.isConnected || element.getRootNode() !== win.document || win.document.styleSheets.length > 0) return undefined;
    if (name === "visibility") return visibleByDefault(element) ? "visible" : undefined;
    const key = displayKey(element);
    if (key === undefined) return undefined;
    let display = displays.get(key);
    if (display === undefined) {
      display = real(element).display;
      displays.set(key, display);
    }
    return display;
  };

  const read = (element: Element, name: string): string => {
    const fast = name === "display" || name === "visibility" ? answer(element, name) : undefined;
    if (fast === undefined || check) {
      const truth = real(element).getPropertyValue(name);
      if (fast !== undefined && fast !== truth) throw new Error(`fast-computed-style: ${name} of ${element.outerHTML.slice(0, 200)} is ${truth}, not ${fast}`);
      return truth;
    }
    return fast;
  };

  win.getComputedStyle = (element: Element, pseudo?: string | null) => {
    // jsdom checks the type of the argument and reports a pseudo-element. Keep both.
    if (!(element instanceof win.Element) || (pseudo !== undefined && pseudo !== null && pseudo !== "")) return real(element, pseudo);
    return new Proxy({} as CSSStyleDeclaration, {
      get(_, name) {
        if (name === "display" || name === "visibility") return read(element, name);
        if (name === "getPropertyValue") return (property: string) => read(element, property);
        const style = real(element);
        const value: unknown = Reflect.get(style, name, style);
        return typeof value === "function" ? value.bind(style) : value;
      },
    });
  };
}

if (typeof window !== "undefined" && typeof window.getComputedStyle === "function") installFastComputedStyle(window);
