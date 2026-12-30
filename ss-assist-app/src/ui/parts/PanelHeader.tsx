import { createContext, useContext, type ReactNode } from "react";
import { createPortal } from "react-dom";

// The header of a panel: its title, the strip of the loop, and its own controls. It shows in the band above Context and the
// panel, as in artboards E01 to E16. The workspace gives the element of the band. Without one, such as in a test of one
// panel, the header stays in its place.
export const PanelBandContext = createContext<HTMLElement | null>(null);

// Gives the focus to the title of a panel and shows the panel from its top. The title is in the band, outside the scroll box,
// so the focus alone does not scroll the panel.
export function focusTitle(title: HTMLElement | null | undefined) {
  if (!title) return;
  title.focus();
  const scroll = title.closest(".panel-band")?.parentElement?.querySelector(":scope > .panel__scroll");
  if (scroll) scroll.scrollTop = 0;
}

// hidden is for a panel that stays open behind another panel, because the band is outside that panel.
export function PanelHeader({ hidden = false, children }: { hidden?: boolean; children: ReactNode }) {
  const band = useContext(PanelBandContext);
  if (hidden) return null;
  const header = <header className="proposal__header">{children}</header>;
  return band === null ? header : createPortal(header, band);
}
