import type { Issue } from "../../domain/proposal";
import { useDebug } from "../debug";
import { BlocksSignOff } from "./BlocksSignOff";

// One issue in part 2. A blocking issue blocks sign-off. The debug detail shows only in Debug.
export function IssueRow({ issue }: { issue: Issue }) {
  const { debug } = useDebug();
  return (
    <li className={issue.blocking ? "issue-row issue-row--blocking" : "issue-row"}>
      {issue.blocking && <BlocksSignOff />}
      <span className="issue-row__title">{issue.title}</span>
      <span className="issue-row__reason">{issue.reason}</span>
      {debug && issue.debug && <code className="issue-row__debug mono">{issue.debug}</code>}
    </li>
  );
}
