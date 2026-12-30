import { describe, it, expect } from "vitest";
import { positionMenu, roomBeside } from "../../src/utils/menuPosition.js";

const viewport = { width: 1000, height: 600 };
const size = { width: 200, height: 300 };

// A point anchor, e.g. a right-click position or a button corner.
const point = (x, y) => ({ top: y, bottom: y, left: x, right: x });

describe("positionMenu", () => {
  it("honours the anchor when there is room", () => {
    expect(positionMenu(point(100, 100), size, { viewport })).toEqual({ left: 100, top: 100 });
  });

  it("applies gapY below the anchor", () => {
    expect(positionMenu(point(100, 100), size, { viewport, gapY: 4 })).toEqual({
      left: 100,
      top: 104,
    });
  });

  it("flips horizontally off the right edge (the ··· menu case)", () => {
    // Anchor at the button's right edge near the viewport's right edge:
    // the menu right-aligns to the anchor instead of overflowing.
    const anchor = point(990, 40);
    expect(positionMenu(anchor, size, { viewport })).toEqual({ left: 790, top: 40 });
  });

  it("flips vertically above a rect anchor near the bottom (the slash menu case)", () => {
    const blockRect = { top: 500, bottom: 520, left: 100, right: 400 };
    const pos = positionMenu(blockRect, size, { viewport, gapY: 4 });
    // Above the block: top = 500 - 4 - 300
    expect(pos).toEqual({ left: 100, top: 196 });
  });

  it("clamps when neither side fits", () => {
    const tall = { width: 200, height: 700 };
    const pos = positionMenu(point(100, 500), tall, { viewport });
    expect(pos.top).toBe(8);
    expect(pos.left).toBe(100);
  });

  it("keeps the margin from every edge", () => {
    const pos = positionMenu(point(-50, -50), size, { viewport });
    expect(pos).toEqual({ left: 8, top: 8 });
  });

  it("respects a custom margin", () => {
    const pos = positionMenu(point(995, 595), size, { viewport, margin: 16 });
    expect(pos).toEqual({ left: 1000 - 200 - 16, top: 600 - 300 - 16 });
  });

  // `align: "end"` is for a trigger at the right of what it belongs to: the
  // code block's language label, where left-aligning hung the menu off the
  // block's right edge into the page margin (2026-09-19).
  describe('align: "end"', () => {
    const label = { top: 200, bottom: 216, left: 540, right: 600 };

    it("puts the menu's right edge on the anchor's", () => {
      const pos = positionMenu(label, size, { viewport, align: "end", gapY: 4 });
      expect(pos).toEqual({ left: 400, top: 220 });
    });

    it("flips to left-aligned when the menu would run off the left edge", () => {
      const nearLeft = { top: 200, bottom: 216, left: 40, right: 100 };
      const pos = positionMenu(nearLeft, size, { viewport, align: "end" });
      expect(pos.left).toBe(40);
    });

    it("clamps when neither edge fits", () => {
      const wide = { width: 990, height: 300 };
      const pos = positionMenu(label, wide, { viewport, align: "end" });
      expect(pos.left).toBe(8);
    });
  });
});

describe("roomBeside", () => {
  const tall = { width: 200, height: 590 };
  const held = (line) => {
    const opts = { gapY: 4 };
    const height = Math.min(tall.height, roomBeside(line, { ...opts, viewportHeight: 600 }));
    return { height, ...positionMenu(line, { ...tall, height }, { ...opts, viewport }) };
  };

  it("holds a menu taller than both sides to the roomier one, clear of its line", () => {
    const high = { top: 250, bottom: 270, left: 100, right: 300 };
    expect(held(high)).toMatchObject({ top: 274, height: 600 - 8 - 274 });
    const low = { top: 350, bottom: 370, left: 100, right: 300 };
    expect(held(low)).toMatchObject({ top: 8, height: 350 - 4 - 8 });
  });

  it("is never negative", () => {
    expect(roomBeside({ top: 0, bottom: 600 }, { viewportHeight: 600 })).toBe(0);
  });
});
