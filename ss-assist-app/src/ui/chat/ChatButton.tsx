import { useLayoutEffect, useRef, type ReactNode, type RefObject } from "react";

// With an icon, the button shows the icon only, and the label is its name and its tooltip.
type ChatButtonProps = { label: string; icon?: ReactNode; onClick: () => void; disabled?: boolean; input: RefObject<HTMLTextAreaElement> };

// A button that goes away when its work is done. When it has the focus at that time, the focus goes to the message box,
// and not to the top of the page.
export function ChatButton({ label, icon, onClick, disabled, input }: ChatButtonProps) {
  const button = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const element = button.current;
    return () => {
      if (element !== null && document.activeElement === element) input.current?.focus();
    };
  }, [input]);
  return (
    <button ref={button} type="button" className={icon ? "icon-button" : "small-button"} {...(icon ? { "aria-label": label, title: label } : {})} disabled={disabled} onClick={onClick}>
      {icon ?? label}
    </button>
  );
}
