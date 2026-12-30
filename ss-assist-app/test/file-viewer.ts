import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import "./dialog";

// Opens a file with its button, gives its name and the text of Source, and closes the viewer.
export async function viewFile(button: string | RegExp): Promise<{ name: string; text: string }> {
  fireEvent.click(screen.getByRole("button", { name: button }));
  const dialog = await waitFor(() => screen.getByRole("dialog"));
  fireEvent.click(within(dialog).getByRole("tab", { name: "Source" }));
  const name = within(dialog).getAllByRole("heading")[0]!.textContent ?? "";
  const text = within(dialog).getByRole("tabpanel").querySelector("pre")?.textContent ?? "";
  fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));
  return { name, text };
}
