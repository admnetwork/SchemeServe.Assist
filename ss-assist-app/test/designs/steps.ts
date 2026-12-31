import { configure, fireEvent, screen, waitFor, within } from "@testing-library/dom";

// The steps of a person in the page. A step waits until its control is there and on. It then waits for the effects of
// React, because an effect can still set the state of a control that is new on the page.
configure({ asyncUtilTimeout: 20_000 });

type Where = Pick<typeof screen, "findByRole" | "findByLabelText">;

export const proposal = () => within(screen.getByRole("region", { name: "Proposal" }));

async function ready<T extends HTMLElement>(control: T): Promise<T> {
  await waitFor(() => {
    if (control.matches(":disabled") || control.getAttribute("aria-disabled") === "true") throw new Error(`This control is off: ${control.outerHTML}`);
  });
  await new Promise((resolve) => setTimeout(resolve, 20));
  return control;
}

export async function press(name: string | RegExp, where: Where = screen): Promise<void> {
  fireEvent.click(await ready(await where.findByRole("button", { name })));
}

export async function tick(name: string | RegExp, where: Where = screen): Promise<void> {
  fireEvent.click(await ready(await where.findByRole("checkbox", { name })));
}

export async function type(label: string, value: string, where: Where = screen): Promise<void> {
  fireEvent.change(await ready(await where.findByLabelText(label)), { target: { value } });
}

export async function openScheme(name: string, id: number): Promise<void> {
  await press("Open or find");
  await type("Scheme name or id", name);
  // The boards show the Saved version, where a change starts.
  fireEvent.click(await screen.findByRole("radio", { name: "Saved" }));
  await press("Find");
  await press(`Open ${name}, id ${id}`);
  await screen.findByRole("heading", { name: `Proposal 1: Open ${name}` });
}
