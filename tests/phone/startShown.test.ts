/** @vitest-environment jsdom */
import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const shown = vi.hoisted(() => vi.fn(async () => {}));
vi.mock("@capacitor/core", () => ({ registerPlugin: () => ({ shown }) }));

import { NOTES_LAND_MS, useStartShown } from "../../src/phone/startShown";

/**
 * Android's launch screen went at the web view's first frame: a blank page
 * showed, then Home over an empty list, then the notes. It now stays until
 * the app says its first screen is drawn.
 */
describe("letting go of the launch screen", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    shown.mockClear();
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it("waits for the notes that were read before the render", () => {
    const { rerender } = renderHook(({ loading }) => useStartShown(true, loading), {
      initialProps: { loading: true },
    });
    expect(shown).not.toHaveBeenCalled();
    rerender({ loading: false });
    expect(shown).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(NOTES_LAND_MS * 2);
    expect(shown).toHaveBeenCalledOnce();
  });

  it("shows without the notes when their read is still going", () => {
    renderHook(() => useStartShown(true, true));
    vi.advanceTimersByTime(NOTES_LAND_MS - 1);
    expect(shown).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(shown).toHaveBeenCalledOnce();
  });

  it("says nothing off the phone", () => {
    renderHook(() => useStartShown(false, false));
    vi.advanceTimersByTime(NOTES_LAND_MS);
    expect(shown).not.toHaveBeenCalled();
  });
});
