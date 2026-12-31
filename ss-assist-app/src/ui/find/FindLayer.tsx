import { useLayoutEffect, useRef, type ReactNode, type RefObject } from "react";

// The area below the subject bar (slice 19 Task 30). The search covers the page while it is open. The page below stays
// mounted, so the conversation and each panel keep their state. It is inert, so the focus and a screen reader stay out of it.
// The search takes the focus when it mounts. After a close, the focus goes back to the control that had it. After a pick,
// or when that control is gone, the focus goes to the button of the subject bar.

export type FindLayerProps = {
  // The open search, or null.
  dialog: ReactNode;
  // The "Open or find" button.
  button: RefObject<HTMLButtonElement>;
  // True when a pick closed the search. The control that opened it can go away with the old view.
  picked: { current: boolean };
  children: ReactNode;
};

export function FindLayer({ dialog, button, picked, children }: FindLayerProps) {
  const page = useRef<HTMLDivElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const isOpen = dialog !== null;

  useLayoutEffect(() => {
    const below = page.current;
    if (!isOpen || !below) return;
    const opener = document.activeElement;
    picked.current = false;
    layer.current?.querySelector<HTMLInputElement>("input[type='search']")?.focus();
    below.setAttribute("inert", "");
    return () => {
      below.removeAttribute("inert");
      // Another control can have the focus already, such as a button of the subject bar.
      const now = document.activeElement;
      if (now !== null && now !== document.body && now !== button.current) return;
      const isThere = !picked.current && opener instanceof HTMLElement && opener !== document.body && opener.isConnected;
      (isThere ? opener : button.current)?.focus();
    };
  }, [isOpen, button, picked]);

  return (
    <div className="find-layer" ref={layer}>
      <div className="find-layer__page" ref={page}>
        {children}
      </div>
      {dialog}
    </div>
  );
}
