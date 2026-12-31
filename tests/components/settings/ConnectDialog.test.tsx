/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import ConnectDialog from "../../../src/components/settings/ConnectDialog";
import { ThemeProvider } from "../../../src/context/ThemeContext";
import type { Sync } from "../../../src/hooks/useSyncStatus";

afterEach(cleanup);

const plan = {
  account: "tester@example.com" as string | null,
  folder: "",
  contents: Promise.resolve({ here: true, dropbox: true }),
};
const connecting = (over: Partial<Sync> = {}) =>
  ({
    choosing: null,
    confirming: null,
    joining: true,
    leaveConnect: vi.fn(),
    openPage: vi.fn(),
    ...over,
  }) as unknown as Sync;
const drawn = (sync: Sync, over = {}) => (
  <ThemeProvider>
    <ConnectDialog sync={sync} notesDir="/Users/tyr/Notes" onClose={vi.fn()} {...over} />
  </ThemeProvider>
);
const button = (name: string) => screen.getByRole("button", { name });

// The steps a connect goes through on the desktop, each in the one dialog.
describe("ConnectDialog", () => {
  it("waits for the browser, opens the page again, and Back, Escape and × each leave their way", () => {
    const sync = connecting();
    const onClose = vi.fn();
    render(drawn(sync, { onClose }));
    expect(screen.getByRole("status").textContent).toBe(
      "Finish signing in in your browser. This will carry on by itself.",
    );
    fireEvent.click(button("Open the page again"));
    expect(sync.openPage).toHaveBeenCalledOnce();
    fireEvent.click(button("Back"));
    fireEvent.keyDown(document, { key: "Escape" });
    expect(sync.leaveConnect).toHaveBeenCalledTimes(2);
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(button("Close"));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("asks which folder, and then waits on Dropbox, no longer on the browser", () => {
    const answer = vi.fn();
    const choosing = { folders: ["Personal"], taken: [], account: "a@example.com", answer };
    const { rerender } = render(drawn(connecting({ choosing })));
    expect(screen.getByText("a@example.com")).toBeTruthy();
    fireEvent.click(screen.getByText("Personal"));
    expect(answer).toHaveBeenCalledWith("Personal");
    rerender(drawn(connecting()));
    expect(screen.getByRole("status").textContent).toBe("Checking your Dropbox…");
    // What it asks next is read out, and a stray Enter there starts nothing.
    expect(document.activeElement?.tagName).toBe("H1");
  });

  it("Escape in the new folder's name closes the field, not the connect", () => {
    const sync = connecting({
      choosing: { folders: ["A"], taken: [], account: null, answer: vi.fn() },
    });
    render(drawn(sync));
    fireEvent.click(screen.getByText("New folder…"));
    fireEvent.keyDown(screen.getByLabelText("New folder's name"), { key: "Escape" });
    expect(screen.queryByLabelText("New folder's name")).toBeNull();
    expect(sync.leaveConnect).not.toHaveBeenCalled();
  });

  it("shows whose Dropbox, both folders and what joins them, and connects only once looked at", async () => {
    const answer = vi.fn();
    const steps: string[] = [];
    const onAgree = vi.fn(async () => void steps.push("folder made"));
    answer.mockImplementation((given) => void steps.push(given));
    let look = (_: { here: boolean; dropbox: boolean }) => {};
    const contents = new Promise<{ here: boolean; dropbox: boolean }>((done) => (look = done));
    render(drawn(connecting({ confirming: { plan: { ...plan, contents }, answer } }), { onAgree }));
    screen.getByText("tester@example.com");
    screen.getByText("~/Notes");
    screen.getByText("Apps/Boojy Notes");
    fireEvent.click(button("Connect and sync"));
    expect(steps).toEqual([]);
    look({ here: true, dropbox: true });
    await screen.findByText(/^Both folders have notes\./);
    fireEvent.click(button("Connect and sync"));
    await waitFor(() => expect(steps).toEqual(["folder made", "connect"]));
  });

  it("another account goes back to the browser, making nothing", async () => {
    const answer = vi.fn();
    const onAgree = vi.fn();
    const confirming = { plan: { ...plan, account: null }, answer };
    const { rerender } = render(drawn(connecting({ confirming }), { onAgree }));
    screen.getByText("Email not verified yet.");
    fireEvent.click(button("Change Dropbox account"));
    await waitFor(() => expect(answer).toHaveBeenCalledWith("other-account"));
    expect(onAgree).not.toHaveBeenCalled();
    rerender(drawn(connecting()));
    expect(button("Open the page again")).toBeTruthy();
  });
});
