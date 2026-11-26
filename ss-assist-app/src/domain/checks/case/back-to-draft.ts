import { passed } from "../types";
import { shows, type StatusCheck } from "./types";

export const backToDraft: StatusCheck = {
  id: "back-to-draft",
  title: "Back to Draft",
  source: "Assumption.",
  run: (input) => (input.target === "Draft" ? shows(input, "Draft moves the case back. Check that this is intended.") : passed()),
};
