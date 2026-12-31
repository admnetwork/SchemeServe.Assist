import { createContext } from "react";

// Opens the Saved version of the open scheme, with one press where a change needs it. Undefined when the Published version is not
// open. off says why it cannot open now.
export type OpenSaved = { open: () => void; off?: string };
export const OpenSavedContext = createContext<OpenSaved | undefined>(undefined);
