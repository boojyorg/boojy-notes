import { describe, expect, it } from "vitest";
import { changePins, parsePins, pinHints, serializePins, mergePins } from "../../src/utils/pinned";

describe("parsePins", () => {
  it("reads back what serializePins writes, in order", () => {
    const list = ["Work/Brief.md", "Plan.md"];
    expect(parsePins(serializePins(list))).toEqual(list);
    expect(serializePins([])).toBe('{\n  "version": 1,\n  "pinned": []\n}\n');
  });

  it("holds nothing for a missing file or one that is not this format", () => {
    for (const text of [null, "", "{", "[]", '"a.md"', '{"pinned":"a.md"}', "null"]) {
      expect(parsePins(text)).toEqual([]);
    }
  });

  it("keeps only paths, each once", () => {
    expect(parsePins('{"pinned":["a.md",3,null,"","a.md","b.md"]}')).toEqual(["a.md", "b.md"]);
  });
});

describe("changePins", () => {
  const list = ["a.md", "Work/b.md", "gone.md"];

  it("pins last, and unpins what is pinned", () => {
    expect(changePins(list, { toggle: "c.md" })).toEqual([...list, "c.md"]);
    expect(changePins(list, { toggle: "Work/b.md" })).toEqual(["a.md", "gone.md"]);
  });

  it("pins several last, in the order given; one already pinned keeps its place, once", () => {
    expect(changePins(list, { added: ["d.md", "Work/b.md", "c.md", "d.md"] })).toEqual([
      ...list,
      "d.md",
      "c.md",
    ]);
    expect(changePins(list, { added: ["a.md"] })).toEqual(list);
  });

  it("a moved note keeps its pin and its place; a path that names no note is left alone", () => {
    expect(
      changePins(list, {
        moved: [
          ["Work/b.md", "Jobs/b.md"],
          ["other.md", "x.md"],
        ],
      }),
    ).toEqual(["a.md", "Jobs/b.md", "gone.md"]);
  });

  it("a move onto a path already pinned leaves one pin", () => {
    expect(changePins(list, { moved: [["Work/b.md", "a.md"]] })).toEqual(["a.md", "gone.md"]);
  });

  it("places a pin before another, or last; a pin already there moves", () => {
    expect(changePins(list, { placed: "c.md", before: "Work/b.md" })).toEqual([
      "a.md",
      "c.md",
      "Work/b.md",
      "gone.md",
    ]);
    expect(changePins(list, { placed: "gone.md", before: "a.md" })).toEqual([
      "gone.md",
      "a.md",
      "Work/b.md",
    ]);
    expect(changePins(list, { placed: "a.md", before: null })).toEqual([
      "Work/b.md",
      "gone.md",
      "a.md",
    ]);
    expect(changePins(list, { placed: "c.md", before: "unpinned.md" })).toEqual([...list, "c.md"]);
  });

  it("a deleted note is unpinned", () => {
    expect(changePins(list, { removed: ["a.md", "nope.md"] })).toEqual(["Work/b.md", "gone.md"]);
  });
});

describe("pinHints", () => {
  const note = (id: string, title: string, folder: string | null = null) => ({ id, title, folder });

  it("says nothing while every name is its own", () => {
    expect(pinHints([note("1", "Plan", "Work"), note("2", "Brief", "Work")]).size).toBe(0);
  });

  it("tells namesakes apart by their folder; the one at the root needs none", () => {
    const hints = pinHints([note("1", "Plan"), note("2", "Plan", "Work"), note("3", "Other")]);
    expect([...hints]).toEqual([["2", "Work"]]);
  });

  it("takes as much of the path as tells them apart, and no more", () => {
    const hints = pinHints([
      note("1", "Plan", "Clients/Acme/Work"),
      note("2", "Plan", "Clients/Bolt/Work"),
      note("3", "Plan", "Home"),
    ]);
    expect(Object.fromEntries(hints)).toEqual({ 1: "Acme/Work", 2: "Bolt/Work", 3: "Home" });
  });
});

describe("mergePins", () => {
  it("is the same list when merged again with the same other side", () => {
    const lists = [[], ["a"], ["a", "b", "c"], ["c", "a"], ["b", "d"], ["d", "c", "b", "a", "e"]];
    for (const base of [null, ...lists])
      for (const here of lists)
        for (const there of lists) {
          const once = mergePins(base, here, there);
          expect(mergePins(base, once, there)).toEqual(once);
          expect(new Set(once).size).toBe(once.length);
        }
  });

  it("changes nothing a side did not", () => {
    expect(mergePins(["a", "b"], ["a", "b"], ["b", "a", "c"])).toEqual(["b", "a", "c"]);
    expect(mergePins(["a", "b"], ["b", "a", "c"], ["a", "b"])).toEqual(["b", "a", "c"]);
    expect(mergePins(["a", "b"], ["a", "b"], ["a", "b"])).toEqual(["a", "b"]);
  });
});
