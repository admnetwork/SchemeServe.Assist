import { useEffect, useId, useLayoutEffect, useRef, type RefObject } from "react";
import { createPortal } from "react-dom";
import type { LeaveQuestion } from "../../jobs/leave";

// The one question before a click drops work in progress (slice 19 Task 24). It covers the page, and the rest of the page is
// inert while it is open. src/jobs/leave.ts has the words, and useLeave holds the question.

type Props = {
  // From useLeave, or from a hook that holds its own question.
  leaving: { question: LeaveQuestion | undefined; stay: () => void; leave: () => void; close: () => void };
  // The control that the person pressed. Without it, the control with the focus gets the focus back.
  opener?: RefObject<HTMLElement | null>;
  // Runs when that control is gone, so that the focus does not go to the page.
  onNoOpener?: () => void;
  // The answer "stay" does something, so the Escape key only closes the question.
  isEscapeClose?: boolean;
  // The open modal dialog that asks. The browser makes the rest of the page inert, so the question must be inside the dialog.
  within?: RefObject<HTMLElement | null>;
};

export function LeaveBox({ leaving, within, isEscapeClose = false, ...rest }: Props) {
  const { question, stay, leave, close } = leaving;
  return question === undefined ? null : createPortal(<Box question={question} onStay={stay} onEscape={isEscapeClose ? close : stay} onLeave={leave} {...rest} />, within?.current ?? document.body);
}

function Box({ question, onStay, onEscape, onLeave, opener, onNoOpener }: Omit<Props, "leaving" | "within" | "isEscapeClose"> & { question: LeaveQuestion; onStay: () => void; onEscape: () => void; onLeave: () => void }) {
  const layer = useRef<HTMLDivElement>(null);
  const first = useRef<HTMLButtonElement>(null);
  const last = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const textId = useId();
  // Gives the page and the focus back. It runs before the answer, so that the answer can move the focus, and only one time.
  const release = useRef(() => {});
  const answer = (action: () => void) => () => {
    release.current();
    action();
  };
  const now = useRef({ escape: answer(onEscape), onNoOpener });
  now.current = { escape: answer(onEscape), onNoOpener };

  useLayoutEffect(() => {
    const pressed = opener?.current ?? document.activeElement;
    const behind = [...(layer.current?.parentElement ?? document.body).children].filter((element) => element !== layer.current && !element.hasAttribute("inert"));
    for (const element of behind) element.setAttribute("inert", "");
    first.current?.focus();
    release.current = () => {
      release.current = () => {};
      for (const element of behind) element.removeAttribute("inert");
      if (pressed instanceof HTMLElement && pressed.isConnected && pressed !== document.body) pressed.focus();
      if (document.activeElement !== pressed || pressed === document.body) now.current.onNoOpener?.();
    };
    return () => release.current();
  }, [opener]);

  // The listener is on the document, so the keys work also after a click beside the buttons.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        now.current.escape();
      } else if (event.key === "Tab") {
        event.preventDefault();
        (document.activeElement === first.current ? last : first).current?.focus();
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, []);

  return (
    <div ref={layer} className="leave-layer">
      <div role="alertdialog" aria-modal="true" aria-labelledby={titleId} aria-describedby={textId} className="leave-box">
        <h2 id={titleId} className="leave-box__title">
          {question.title}
        </h2>
        <div id={textId}>
          {question.lines.map((line, index) => (
            <p key={index} className="leave-box__text">
              {line}
            </p>
          ))}
        </div>
        <div className="leave-box__buttons">
          <button ref={first} type="button" className="primary-button primary-button--small" onClick={answer(onStay)}>
            {question.stay}
          </button>
          <button ref={last} type="button" className="small-button" onClick={answer(onLeave)}>
            {question.leave}
          </button>
        </div>
      </div>
    </div>
  );
}
