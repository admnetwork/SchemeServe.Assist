import { useCallback, useState } from "react";
import { parseCaseId } from "../../client/cases";

// The case id box. An id that is not a whole number sends no call, and invalid is then true until the text changes.
export function useCaseIdBox(onOpen: (caseId: number) => void) {
  const [text, setValue] = useState("");
  const [invalid, setInvalid] = useState(false);
  const setText = useCallback((value: string) => {
    setValue(value);
    setInvalid(false);
  }, []);

  function submit() {
    const caseId = parseCaseId(text);
    if (caseId === null) {
      setInvalid(true);
      return;
    }
    onOpen(caseId);
  }

  return { text, setText, invalid, submit };
}
