import { fireEvent, screen, within } from "@testing-library/react";

// Shows proposal n through the History list of the top bar. The test must render App, because App renders the top bar.
export function pickProposal(n: number): void {
  fireEvent.click(screen.getByRole("button", { name: /^History, / }));
  const list = within(screen.getByRole("list", { name: "Proposals of this session" }));
  fireEvent.click(list.getByRole("button", { name: new RegExp(`^Proposal ${n}(?!\\d)`) }));
}
