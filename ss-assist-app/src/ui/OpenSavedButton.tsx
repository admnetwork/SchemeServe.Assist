import { useContext } from "react";
import { VERSION_TEXT } from "../domain/scheme-version";
import { OpenSavedContext } from "./open-saved";

// Shows only while the Published version is open.
export function OpenSavedButton() {
  const saved = useContext(OpenSavedContext);
  if (!saved) return null;
  return (
    <button type="button" className="small-button" disabled={saved.off !== undefined} title={saved.off} onClick={saved.open}>
      {VERSION_TEXT.openSavedButton}
    </button>
  );
}
