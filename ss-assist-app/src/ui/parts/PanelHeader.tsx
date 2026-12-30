import { createContext, useContext, type ReactNode } from "react";
import { createPortal } from "react-dom";

// The header of a panel: its title, the strip of the loop, and its own controls. It shows in the band above Context and the
// panel, as in artboards E01 to E16. The workspace gives the element of the band. Without one, such as in a test of one
// panel, the header stays in its place.
export const PanelBandContext = createContext<HTMLElement | null>(null);

// hidden is for a panel that stays open behind another panel, because the band is outside that panel.
export function PanelHeader({ hidden = false, children }: { hidden?: boolean; children: ReactNode }) {
  const band = useContext(PanelBandContext);
  if (hidden) return null;
  const header = <header className="proposal__header">{children}</header>;
  return band === null ? header : createPortal(header, band);
}
