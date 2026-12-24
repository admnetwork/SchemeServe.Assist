import { useLayoutEffect, useRef, type RefObject } from "react";

type ChatButtonProps = { label: string; onClick: () => void; disabled?: boolean; input: RefObject<HTMLTextAreaElement> };

// A button that goes away when its work is done. When it has the focus at that time, the focus goes to the message box,
// and not to the top of the page.
export function ChatButton({ label, onClick, disabled, input }: ChatButtonProps) {
  const button = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const element = button.current;
    return () => {
      if (element !== null && document.activeElement === element) input.current?.focus();
    };
  }, [input]);
  return (
    <button ref={button} type="button" className="small-button" disabled={disabled} onClick={onClick}>
      {label}
    </button>
  );
}
