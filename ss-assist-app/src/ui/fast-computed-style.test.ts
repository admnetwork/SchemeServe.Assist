// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
// @ts-expect-error jsdom 30 has no types, and the package does not have @types/jsdom.
import { JSDOM } from "jsdom";
import { cpuTimer } from "../../test/cpu-time";

// The setup file test/fast-computed-style.ts answers display and visibility from a cache. A new JSDOM window has the real
// function, so each case compares the two.
const CASES = [
  "<div></div>",
  "<div hidden></div>",
  '<div hidden="until-found"></div>',
  "<span></span>",
  '<div style="display: none"></div>',
  '<div style="visibility: hidden"><b></b></div>',
  '<div style="visibility: hidden"><b style="visibility: visible"></b></div>',
  '<div style="display: none"><b style="display: inherit"></b></div>',
  "<details><summary>a</summary><summary>b</summary><p></p></details>",
  "<details open><summary>a</summary><p></p></details>",
  "<dialog></dialog>",
  "<dialog open></dialog>",
  "<div popover></div>",
  '<input type="hidden"><input type="HIDDEN"><input type="text"><button></button>',
  "<table><thead hidden><tr><th>a</th></tr></thead><tbody><tr hidden><td>b</td></tr><tr><td>c</td></tr></tbody></table>",
  "<ul><li>a</li></ul>",
  "<svg><title>a</title><path></path></svg>",
];

afterEach(() => {
  document.head.replaceChildren();
  document.body.replaceChildren();
});

describe("the fast computed style", () => {
  it.each(CASES)("gives the same display and visibility as jsdom for %s", (html) => {
    const real = new JSDOM(`<!doctype html><body>${html}</body>`).window;
    document.body.innerHTML = html;
    const own = [...document.body.querySelectorAll("*")];
    const expected = [...real.document.body.querySelectorAll("*")].map((element) => real.getComputedStyle(element));
    expect(own.length).toBeGreaterThan(0);
    expect(own.map((element) => [getComputedStyle(element).display, getComputedStyle(element).getPropertyValue("visibility")])).toEqual(
      expected.map((style) => [style.display, style.visibility]),
    );
  });

  it("follows a change of the element and of its parent", () => {
    document.body.innerHTML = "<div><p></p></div>";
    const [div, p] = [document.querySelector("div")!, document.querySelector("p")!];
    expect([getComputedStyle(p).display, getComputedStyle(p).visibility]).toEqual(["block", "visible"]);
    p.hidden = true;
    div.style.visibility = "hidden";
    expect([getComputedStyle(p).display, getComputedStyle(p).visibility]).toEqual(["none", "hidden"]);
    p.hidden = false;
    div.style.visibility = "";
    expect([getComputedStyle(p).display, getComputedStyle(p).visibility]).toEqual(["block", "visible"]);
  });

  it("asks jsdom when the page has a style sheet, and for each other property", () => {
    document.body.innerHTML = '<p class="x" style="color: rgb(1, 2, 3)"></p>';
    const p = document.querySelector("p")!;
    expect(getComputedStyle(p).display).toBe("block");
    expect(getComputedStyle(p).color).toBe("rgb(1, 2, 3)");
    document.head.innerHTML = "<style>.x { display: none; visibility: hidden }</style>";
    expect([getComputedStyle(p).display, getComputedStyle(p).visibility]).toEqual(["none", "hidden"]);
  });
});

describe("the processor timer", () => {
  it("counts work, and does not count a wait", async () => {
    const waited = cpuTimer();
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(waited()).toBeLessThan(150);
    const worked = cpuTimer();
    const end = performance.now() + 200;
    while (worked() < 50 && performance.now() < end + 5000);
    expect(worked()).toBeGreaterThanOrEqual(50);
  });
});
