import { describe, expect, it } from "vitest";
import { edgeScrollSpeed } from "../../src/utils/edgeScroll";

describe("edgeScrollSpeed", () => {
  const top = 100;
  const bottom = 500;

  it("holds the list still outside it and in its middle", () => {
    expect(edgeScrollSpeed(99, top, bottom)).toBe(0);
    expect(edgeScrollSpeed(501, top, bottom)).toBe(0);
    expect(edgeScrollSpeed(300, top, bottom)).toBe(0);
    expect(edgeScrollSpeed(156, top, bottom)).toBe(0);
    expect(edgeScrollSpeed(444, top, bottom)).toBe(0);
  });

  it("scrolls up near the top and down near the bottom, fastest on the edge", () => {
    expect(edgeScrollSpeed(100, top, bottom)).toBe(-900);
    expect(edgeScrollSpeed(500, top, bottom)).toBe(900);
    expect(edgeScrollSpeed(128, top, bottom)).toBe(-225);
    expect(edgeScrollSpeed(472, top, bottom)).toBe(225);
  });

  it("creeps first: halfway into the band is a quarter of the speed", () => {
    const slow = edgeScrollSpeed(150, top, bottom);
    expect(slow).toBeLessThan(0);
    expect(slow).toBeGreaterThan(-20);
  });

  it("keeps a still middle in a list too short for two full bands", () => {
    expect(edgeScrollSpeed(145, 100, 190)).toBe(0);
    expect(edgeScrollSpeed(100, 100, 190)).toBe(-900);
    expect(edgeScrollSpeed(100, 100, 100)).toBe(0);
  });
});
