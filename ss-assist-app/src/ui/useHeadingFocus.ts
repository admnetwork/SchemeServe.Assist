import { useCallback, useRef } from "react";
import type { HeadingFocus } from "../jobs/workspace/open-case-by-id";
import { focusTitle } from "./parts/PanelHeader";

// The focus on the heading of the panel in view, after a control that goes away or that shows another panel.
export function useHeadingFocus() {
  const panel = useRef<HTMLDivElement>(null);
  const isAsked = useRef(false);
  // The heading of the panel in view. It is in the band above the panel, in the same section.
  const headingInView = () => {
    const headings = panel.current?.closest("section")?.querySelectorAll<HTMLElement>("h1[tabindex='-1']") ?? [];
    return [...headings].find((item) => item.closest("[hidden]") === null);
  };
  const ask = useCallback(() => void (isAsked.current = true), []);
  const heading: HeadingFocus = {
    ask,
    askIfFree: () => {
      const { activeElement } = document;
      if (activeElement === null || activeElement === document.body || activeElement === headingInView()) ask();
    },
  };
  const focusNow = () => focusTitle(headingInView());
  // The page calls it after each render.
  const focusIfAsked = () => {
    if (!isAsked.current) return;
    isAsked.current = false;
    focusNow();
  };
  return { panel, heading, focusNow, focusIfAsked };
}
