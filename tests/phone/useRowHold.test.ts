/** @vitest-environment jsdom */
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type RowTouch, useRowHold } from "../../src/phone/useRowHold";
import { HOLD_MS, HOLD_SLOP } from "../../src/utils/holdGesture";

// The gesture alone: which touches lift a row, and how each ends. The drag it
// drives is useSidebarDrag's; both together, with real touches, are
// e2e/phone-home-drag.spec.ts.

let list: HTMLElement;
let row: HTMLElement;
let words: HTMLElement;
let drag: { [K in keyof RowTouch]: ReturnType<typeof vi.fn> };
let felt: ReturnType<typeof vi.fn>;
let menus: { x: number; y: number }[];

const touch = (
  type: "touchstart" | "touchmove" | "touchend" | "touchcancel",
  at: [number, number] | null,
  { on = words as Element, finger = 0, others = [] as { identifier: number }[] } = {},
) => {
  const e = new Event(type, { bubbles: true, cancelable: true });
  const one = { identifier: finger, clientX: at?.[0] ?? 0, clientY: at?.[1] ?? 0 };
  const down = type === "touchstart" || type === "touchmove";
  Object.assign(e, { touches: down ? [one, ...others] : others, changedTouches: [one] });
  act(() => void on.dispatchEvent(e));
  return e;
};
const wait = (ms = HOLD_MS) => act(() => void vi.advanceTimersByTime(ms));

beforeEach(() => {
  vi.useFakeTimers();
  document.body.innerHTML = `
    <div id="list">
      <button data-note-id="n1"><span>Plan</span></button>
      <button data-note-id="n2"><input /></button>
      <button data-file-path="a.pdf">a</button>
    </div>`;
  list = document.getElementById("list") as HTMLElement;
  row = list.querySelector("[data-note-id]") as HTMLElement;
  words = row.querySelector("span") as HTMLElement;
  drag = {
    lift: vi.fn(),
    move: vi.fn(),
    drop: vi.fn(),
    cancel: vi.fn(),
    putDown: vi.fn(() => true),
  };
  felt = vi.fn();
  window.boojyPhoneAPI = { holdFelt: felt } as unknown as Window["boojyPhoneAPI"];
  menus = [];
  row.addEventListener("contextmenu", (e) => menus.push({ x: e.clientX, y: e.clientY }));
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  delete window.boojyPhoneAPI;
  document.body.innerHTML = "";
});

const mount = (enabled = true) => renderHook(() => useRowHold({ current: list }, enabled, drag));

describe("the hold on a row of Home", () => {
  it("a tap is the browser's: nothing lifts, and its release is not refused", () => {
    mount();
    touch("touchstart", [50, 50]);
    wait(HOLD_MS - 50);
    expect(touch("touchend", [50, 50]).defaultPrevented).toBe(false);
    wait();
    expect(drag.lift).not.toHaveBeenCalled();
  });

  it("a finger that moves first is scrolling, however long it then rests", () => {
    mount();
    touch("touchstart", [50, 50]);
    expect(touch("touchmove", [50, 50 + HOLD_SLOP + 1]).defaultPrevented).toBe(false);
    wait(HOLD_MS * 3);
    expect(drag.lift).not.toHaveBeenCalled();
    expect(felt).not.toHaveBeenCalled();
  });

  it("held still, the row lifts, felt once; let go there, it is the row's own menu", () => {
    mount();
    touch("touchstart", [50, 50]);
    touch("touchmove", [52, 53]); // a still finger wobbles
    wait();
    expect(drag.lift).toHaveBeenCalledExactlyOnceWith(row, 50, 50);
    expect(felt).toHaveBeenCalledOnce();
    expect(menus).toEqual([]);
    expect(touch("touchmove", [53, 52]).defaultPrevented).toBe(true);
    expect(drag.move).not.toHaveBeenCalled();
    // Refused, so no click opens the note.
    expect(touch("touchend", [53, 52]).defaultPrevented).toBe(true);
    expect(drag.putDown).toHaveBeenCalledOnce();
    expect(drag.drop).not.toHaveBeenCalled();
    expect(menus).toEqual([{ x: 50, y: 50 }]);
  });

  it("moved, it drags, and stays a drag when the finger comes back", () => {
    mount();
    touch("touchstart", [50, 50]);
    wait();
    touch("touchmove", [50, 90]);
    touch("touchmove", [50, 51]);
    expect(drag.move.mock.calls).toEqual([
      [50, 90],
      [50, 51],
    ]);
    touch("touchend", [50, 51]);
    expect(drag.drop).toHaveBeenCalledOnce();
    expect(menus).toEqual([]);
  });

  it("a hold ended by Back opens no menu when the finger lifts", () => {
    mount();
    drag.putDown.mockReturnValue(false);
    touch("touchstart", [50, 50]);
    wait();
    touch("touchend", [50, 50]);
    expect(menus).toEqual([]);
  });

  it("Android's long press is refused and taken as the hold, early or late", () => {
    mount();
    const press = () => {
      const e = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
      act(() => void words.dispatchEvent(e));
      return e.defaultPrevented;
    };
    touch("touchstart", [50, 50]);
    wait(HOLD_MS - 100);
    expect(press()).toBe(true);
    expect(drag.lift).toHaveBeenCalledOnce();
    wait();
    expect(press()).toBe(true);
    expect(drag.lift).toHaveBeenCalledOnce();
    expect(menus).toEqual([]);
    touch("touchend", [50, 50]);
    expect(menus).toHaveLength(1);
    // With no finger here (TalkBack, a mouse) it is the row's menu, as ever.
    expect(press()).toBe(false);
    expect(menus).toHaveLength(2);
  });

  it("taken away by the system, by the app leaving the screen or by a lost lift, it goes home", () => {
    const { unmount } = mount();
    const held = () => {
      touch("touchstart", [50, 50]);
      wait();
    };
    held();
    touch("touchcancel", [50, 50]);
    expect(drag.cancel).toHaveBeenCalledTimes(1);

    held();
    act(() => void window.dispatchEvent(new Event("blur")));
    expect(drag.cancel).toHaveBeenCalledTimes(2);

    held();
    const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    hidden.mockRestore();
    expect(drag.cancel).toHaveBeenCalledTimes(3);

    // The lift was never heard; the next finger is a new touch.
    held();
    held();
    expect(drag.cancel).toHaveBeenCalledTimes(4);
    expect(drag.lift).toHaveBeenCalledTimes(5);
    unmount();
    expect(drag.cancel).toHaveBeenCalledTimes(5);
    expect(drag.drop).not.toHaveBeenCalled();
  });

  it("a second finger before the hold ends it, and beside a held row is ignored", () => {
    mount();
    touch("touchstart", [50, 50]);
    touch("touchstart", [50, 50], { others: [{ identifier: 1 }] });
    wait();
    expect(drag.lift).not.toHaveBeenCalled();

    touch("touchstart", [50, 50]);
    wait();
    touch("touchstart", [90, 90], { finger: 1, others: [{ identifier: 0 }] });
    touch("touchend", [90, 90], { finger: 1, others: [{ identifier: 0 }] });
    expect(drag.cancel).not.toHaveBeenCalled();
    touch("touchmove", [50, 90]);
    touch("touchend", [50, 90]);
    expect(drag.drop).toHaveBeenCalledOnce();
  });

  it("follows a finger whose row a sync has redrawn away", () => {
    mount();
    touch("touchstart", [50, 50]);
    wait();
    row.remove();
    touch("touchmove", [50, 90]);
    touch("touchend", [50, 90]);
    expect(drag.move).toHaveBeenCalledOnce();
    expect(drag.drop).toHaveBeenCalledOnce();
  });

  it("is for notes, folders and pins alone: never a file, a rename's field, or off the phone", () => {
    const { unmount } = mount();
    for (const on of [list.querySelector("[data-file-path]"), list.querySelector("input"), list]) {
      touch("touchstart", [50, 50], { on: on as Element });
      wait();
      touch("touchend", [50, 50], { on: on as Element });
    }
    unmount();
    mount(false);
    touch("touchstart", [50, 50]);
    wait();
    expect(drag.lift).not.toHaveBeenCalled();
  });
});
