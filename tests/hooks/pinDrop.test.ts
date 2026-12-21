import { describe, expect, it } from "vitest";
import { pinSlot } from "../../src/hooks/pinDrop";

describe("pinSlot", () => {
  it("a row takes a neighbour's place once past its middle, and holds at both ends", () => {
    // Rows 30 apart from 100.
    expect(pinSlot(100, 100, 30, 3)).toBe(0);
    expect(pinSlot(114, 100, 30, 3)).toBe(0);
    expect(pinSlot(116, 100, 30, 3)).toBe(1);
    expect(pinSlot(160, 100, 30, 3)).toBe(2);
    expect(pinSlot(400, 100, 30, 3)).toBe(2);
    expect(pinSlot(-50, 100, 30, 3)).toBe(0);
  });
});
