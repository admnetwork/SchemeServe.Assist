import type { Issue } from "../../domain/proposal";

// One issue in part 2. A blocking issue blocks sign-off.
export function IssueRow({ issue }: { issue: Issue }) {
  return (
    <li className={issue.blocking ? "issue-row issue-row--blocking" : "issue-row"}>
      {issue.blocking && <span className="issue-row__label">Blocks sign-off</span>}
      <span className="issue-row__title">{issue.title}</span>
      <span className="issue-row__reason">{issue.reason}</span>
    </li>
  );
}
