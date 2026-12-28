import { describe, expect, it } from "vitest";
import type { NoteData } from "../../src/types/notes";
import { itemCount, sharedParent, topLevel } from "../../src/utils/rowSelection";

const noteData = {
  five: { id: "five", title: "Five", folder: "Four" },
  deep: { id: "deep", title: "Deep", folder: "Four/Sub" },
  near: { id: "near", title: "Near", folder: "Four-2" },
  one: { id: "one", title: "One", folder: null },
} as unknown as NoteData;

describe("topLevel: what an action on the selected rows touches", () => {
  it("leaves out what lies inside a selected folder, however deep", () => {
    const items = { notes: ["five", "deep", "near", "one"], folders: ["Four/Sub", "Four"] };
    expect(topLevel(items, noteData)).toEqual({ notes: ["near", "one"], folders: ["Four"] });
    // The count is still of the rows chosen.
    expect(itemCount(items)).toBe("6 items");
  });

  it("keeps a row whose folder is not selected, and drops a note that is gone", () => {
    expect(topLevel({ notes: ["five", "gone"], folders: ["Four/Sub"] }, noteData)).toEqual({
      notes: ["five"],
      folders: ["Four/Sub"],
    });
  });

  it("the shared parent is that of what moves", () => {
    expect(sharedParent({ notes: ["five"], folders: ["Four"] }, noteData)).toBeNull();
    expect(sharedParent({ notes: ["deep"], folders: ["Four/Sub"] }, noteData)).toBe("Four");
    expect(sharedParent({ notes: ["five", "one"] }, noteData)).toBeUndefined();
  });
});
