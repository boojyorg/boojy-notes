/** @vitest-environment jsdom */
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const history = vi.hoisted(() => ({ savePoint: vi.fn(), name: vi.fn(), leave: vi.fn() }));
vi.mock("../../src/services/apiProvider", () => ({ getAPI: () => ({ history }) }));

import { useSavePoint } from "../../src/hooks/useSavePoint";

beforeEach(() => {
  history.savePoint.mockReset().mockResolvedValue({ ok: true, id: "v1" });
});
afterEach(cleanup);

/** Presses ⌘S; answers what was said, and whether the history was asked. */
async function press(saved: boolean) {
  const showToast = vi.fn();
  const { result } = renderHook(() =>
    useSavePoint({
      activeNote: "n1",
      activeNoteRef: { current: "n1" },
      saveNote: async () => saved,
      toasts: [],
      showToast,
      updateToast: vi.fn(),
      holdToast: vi.fn(),
    }),
  );
  await act(() => result.current());
  return showToast.mock.calls.map(([words, kind]) => [kind, words]);
}

describe("a save point", () => {
  it("is made of the file once the note is in it", async () => {
    expect(await press(true)).toEqual([["done", "Save point"]]);
  });

  // The file held older text: the receipt spoke of words that were never kept.
  it("is refused when the note's save failed", async () => {
    expect(await press(false)).toEqual([
      ["warning", expect.stringMatching(/^Save point not made: your latest edits/)],
    ]);
    expect(history.savePoint).not.toHaveBeenCalled();
  });

  it("says so when the history itself can't be written", async () => {
    history.savePoint.mockRejectedValue(new Error("disk full"));
    expect(await press(true)).toEqual([
      ["warning", expect.stringMatching(/^Save point not made: its version history/)],
    ]);
  });
});
