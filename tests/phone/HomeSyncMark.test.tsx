/** @vitest-environment jsdom */
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ThemeProvider } from "../../src/context/ThemeContext";
import { HomeTop } from "../../src/phone/HomeChrome";
import { DONE_SHOWS_MS } from "../../src/phone/syncTurn";

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const top = (syncState?: string) => (
  <ThemeProvider>
    <HomeTop
      onTop={() => {}}
      onSearch={() => {}}
      onMenu={() => {}}
      menuOpen={false}
      syncTrouble={syncState === "problem"}
      syncState={syncState}
    />
  </ThemeProvider>
);
const marks = () => ({
  turning: screen.queryByTestId("home-sync-turning"),
  synced: screen.queryByTestId("home-sync-synced"),
});
const none = { turning: null, synced: null };

/**
 * Sync at work showed only inside the ··· menu: Home changed under the
 * person's eyes with nothing to say why.
 */
describe("the sync mark at the end of Home's Search field", () => {
  it("shows nothing at rest, offline, in trouble or with no Dropbox", () => {
    for (const state of [undefined, "off", "synced", "offline", "problem"]) {
      render(top(state));
      expect(marks()).toEqual(none);
      cleanup();
    }
  });

  it("turns while a pass runs, ends in a tick for a moment, then goes", () => {
    const { rerender } = render(top("synced"));
    rerender(top("syncing"));
    expect(marks().turning?.querySelector(".sync-turning")).not.toBeNull();
    expect(marks().synced).toBeNull();
    rerender(top("synced"));
    expect(marks().turning).toBeNull();
    expect(marks().synced).not.toBeNull();
    act(() => void vi.advanceTimersByTime(DONE_SHOWS_MS - 1));
    expect(marks().synced).not.toBeNull();
    act(() => void vi.advanceTimersByTime(1));
    expect(marks()).toEqual(none);
  });

  it("ends in no tick when the pass ended in trouble or offline", () => {
    for (const end of ["problem", "offline"]) {
      const { rerender } = render(top("syncing"));
      rerender(top(end));
      expect(marks()).toEqual(none);
      cleanup();
    }
  });

  it("leaves the field saying Search, and named for what it searches", () => {
    render(top("syncing"));
    expect(screen.getByRole("button", { name: "Search notes" })).toHaveTextContent(/^Search$/);
  });

  // Part of the field: it is no control of its own, and says nothing twice to a screen reader.
  it("is drawn inside the Search button, for the eye alone", () => {
    render(top("syncing"));
    const mark = marks().turning as HTMLElement;
    expect(mark.closest("button")).toBe(screen.getByTestId("home-search"));
    expect(mark.getAttribute("aria-hidden")).toBe("true");
    expect(screen.getByRole("button", { name: "Search notes" })).toBe(
      screen.getByTestId("home-search"),
    );
  });
});
