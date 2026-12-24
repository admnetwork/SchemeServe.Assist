import { useLayoutEffect, type RefObject } from "react";

// Make a text box as high as its text, for a browser with no field-sizing. In the other browsers, .composer__input does it.
// The style sheet sets the smallest and the largest height for both.
export function useGrow(input: RefObject<HTMLTextAreaElement>, text: string): void {
  useLayoutEffect(() => {
    const box = input.current;
    if (!box || globalThis.CSS?.supports?.("field-sizing", "content")) return;
    // A fixed height hides that the text got shorter.
    box.style.height = "auto";
    box.style.height = `${box.scrollHeight}px`;
  }, [input, text]);
}
