import { describe, expect, it } from "vitest";
import { HOME_LIST_END, NEW_NOTE_LIFT, toastFoot } from "../../src/phone/HomeChrome";
import { NAV_BAR_H } from "../../src/utils/uiScale";

describe("where the phone's toasts stand", () => {
  // A toast that waits for its × must not cover the one button Home has.
  it("is above the New note button on Home, by the air the list's end keeps", () => {
    expect(toastFoot(true)).toBe(`calc(${HOME_LIST_END}px + ${NAV_BAR_H})`);
    expect(HOME_LIST_END).toBeGreaterThan(NEW_NOTE_LIFT + 72);
  });

  it("is just above the gesture bar on a note, where there is no button", () => {
    expect(toastFoot(false)).toBe(`calc(${NEW_NOTE_LIFT}px + ${NAV_BAR_H})`);
  });

  it("is above the bar at a note's foot, which Home never shows", () => {
    expect(toastFoot(false, 44)).toBe("52px");
    expect(toastFoot(true, 44)).toBe(toastFoot(true));
  });
});
