/** @vitest-environment jsdom */
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useDeletedNotice } from "../../src/hooks/useDeletedNotice";
import { useToast } from "../../src/hooks/useToast";

const row = (id: string) => ({ id, name: id, folder: "", at: 1 });
const hook = (ids: string[]) =>
  renderHook(
    ({ items }) => {
      const { toasts, showToast, dismissToast } = useToast();
      return { toasts, show: useDeletedNotice({ items, showToast, dismissToast }) };
    },
    { initialProps: { items: ids.map(row) } },
  );

describe("the notice that a note was deleted outside", () => {
  it("waits for a list read after it, then ends as the note leaves it", () => {
    const { result, rerender } = hook([]);
    act(() => result.current.show("a", "A", vi.fn()));
    rerender({ items: [] });
    expect(result.current.toasts).toHaveLength(1);
    rerender({ items: [row("a")] });
    expect(result.current.toasts).toHaveLength(1);
    rerender({ items: [] });
    expect(result.current.toasts).toEqual([]);
  });

  it("ends for its own note alone", () => {
    const { result, rerender } = hook(["a", "b"]);
    act(() => result.current.show("a", "A", vi.fn()));
    act(() => result.current.show("b", "B", vi.fn()));
    rerender({ items: [row("b")] });
    expect(result.current.toasts.map((t) => t.message)).toEqual([expect.stringContaining('"B"')]);
  });

  it("is one for a note deleted again, and ends again", () => {
    const { result, rerender } = hook(["a"]);
    act(() => result.current.show("a", "A", vi.fn()));
    act(() => result.current.show("a", "A", vi.fn()));
    expect(result.current.toasts).toHaveLength(1);
    rerender({ items: [] });
    act(() => result.current.show("a", "A", vi.fn()));
    expect(result.current.toasts).toHaveLength(1);
    rerender({ items: [row("a")] });
    rerender({ items: [] });
    expect(result.current.toasts).toEqual([]);
  });
});
