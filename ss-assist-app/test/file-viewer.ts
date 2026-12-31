import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import "./dialog";

// Opens a file with its button, gives its name and the text of Source, and closes the viewer.
export async function viewFile(button: string | RegExp): Promise<{ name: string; text: string }> {
  fireEvent.click(screen.getByRole("button", { name: button }));
  const dialog = await waitFor(() => screen.getByRole("dialog"));
  fireEvent.click(within(dialog).getByRole("tab", { name: "Source" }));
  const name = within(dialog).getAllByRole("heading")[0]!.textContent ?? "";
  // Source is a text box for a person who can edit, and plain text for the others.
  const shown = within(dialog).getByRole("tabpanel").querySelector("pre, textarea");
  const text = shown instanceof HTMLTextAreaElement ? shown.value : (shown?.textContent ?? "");
  fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));
  return { name, text };
}

// Opens a file of a kind with no Source, gives its name and the words of the viewer, and closes the viewer.
export async function viewWords(button: string): Promise<{ name: string; words: string }> {
  fireEvent.click(screen.getByRole("button", { name: button }));
  const dialog = await waitFor(() => screen.getByRole("dialog"));
  const name = within(dialog).getAllByRole("heading")[0]!.textContent ?? "";
  const words = dialog.textContent ?? "";
  fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));
  return { name, words };
}
