import { useEffect } from "react";

// The browser asks the person before the page closes, while the page has a text or a file that the close would lose.
export function useUnloadAsk(canLose: boolean) {
  useEffect(() => {
    if (!canLose) return;
    const ask = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      // Some browsers read returnValue only.
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, [canLose]);
}
