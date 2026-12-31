import { signOffText, type SignOff, type SignOffUnit } from "../../jobs/run-result";
import { formatTime } from "./SourceRow";

// Who confirmed, when, and on which environment (Q4 of slice 19). Each result with a Confirm uses it: the submission, the cases,
// and the scheme edit. The name of a person must not go to the session recording.
export function SignOffLine({ signOff, environment, included, of, unit }: { signOff: SignOff; environment: string; included: number; of: number; unit: SignOffUnit }) {
  return (
    <p className="proposal-part__text" data-clarity-mask="true">
      {signOffText(signOff.by, formatTime(signOff.at), environment, included, of, unit)}
    </p>
  );
}
