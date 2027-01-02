import { describe, expect, it } from "vitest";
import { folderInUse, whyInUse } from "../../src/phone/folderInUse";

const at = (root: string) => ({
  tree: `content://com.android.externalstorage.documents/tree/${encodeURIComponent(root)}`,
  root,
});
const held = [
  { folder: at("primary:Documents/Notes"), location: "Phone" },
  { folder: at("primary:Work/Team"), location: "Team" },
];
const why = (place: string) => {
  const found = folderInUse(at(place).tree, held);
  return found && whyInUse(found);
};

// No two storage locations may share files: one folder, or one inside the other.
describe("a folder that shares files with a storage location", () => {
  it("says which location has that very folder", () => {
    expect(why("primary:Work/Team")).toBe(
      "The location “Team” already keeps its notes in that folder (Work/Team). Choose a different folder.",
    );
  });

  it("says which location it is inside, however deep, and to choose one outside", () => {
    for (const place of ["primary:Documents/Notes/Work", "primary:Documents/Notes/Work/2027"])
      expect(why(place)).toBe(
        "That folder is inside Documents/Notes, where the location “Phone” keeps its notes. Choose a folder outside it.",
      );
  });

  it("says which location's folder it contains", () => {
    expect(why("primary:Work")).toBe(
      "That folder contains Work/Team, where the location “Team” keeps its notes. Choose a folder that doesn't contain it.",
    );
  });

  it("leaves a neighbour alone, one whose name only begins the same too", () => {
    for (const place of [
      "primary:Documents/Notes 2",
      "primary:Documents/Work",
      "1234-ABCD:Work/Team",
    ])
      expect(why(place)).toBeNull();
  });
});
