import { describe, expect, it } from "vitest";
import {
  changeFolderStyles,
  FOLDER_COLOURS,
  FOLDER_ICONS,
  type FolderStyle,
  mergeFolderStyles,
  parseFolderStyles,
  readableFolderStyles,
  serializeFolderStyles,
} from "../../src/utils/folderStyles";

const styles = (folders: Record<string, FolderStyle>) => new Map(Object.entries(folders));
const plain = (map: ReadonlyMap<string, FolderStyle>) => Object.fromEntries(map);

describe("the folders' file", () => {
  it("round-trips, sorted, so two devices holding the same styles hold the same bytes", () => {
    const text = serializeFolderStyles(
      styles({ Work: { icon: "briefcase", colour: "blue" }, Home: { colour: "red" } }),
    );
    expect(text).toBe(
      `${JSON.stringify(
        {
          version: 1,
          folders: { Home: { colour: "red" }, Work: { icon: "briefcase", colour: "blue" } },
        },
        null,
        2,
      )}\n`,
    );
    expect(serializeFolderStyles(parseFolderStyles(text))).toBe(text);
  });

  it("holds none when missing or not this format, and drops only the entries it can't use", () => {
    for (const text of [null, "", "{ no", "null", "[]", "{}", '{"folders":[]}', '{"folders":1}'])
      expect(readableFolderStyles(text)).toBeNull();
    expect(
      plain(
        parseFolderStyles(
          '{"folders":{"A":{"icon":7,"colour":"red"},"B":null,"C":"x","D":{},"":{"icon":"star"},"E":{"icon":"future"}}}',
        ),
      ),
    ).toEqual({ A: { colour: "red" }, E: { icon: "future" } });
  });

  it("a folder may be called anything", () => {
    const text = '{"folders":{"__proto__":{"icon":"star"},"constructor":{"colour":"red"}}}';
    const read = parseFolderStyles(text);
    expect(read.get("__proto__")).toEqual({ icon: "star" });
    expect(parseFolderStyles(serializeFolderStyles(read))).toEqual(read);
    expect(read.get("toString")).toBeUndefined();
  });
});

describe("a change", () => {
  it("sets the icon and the colour apart, and each default apart; plain again, no entry", () => {
    let now = changeFolderStyles(new Map(), { path: "Work", choice: { colour: "blue" } });
    now = changeFolderStyles(now, { path: "Work", choice: { icon: "star" } });
    expect(plain(now)).toEqual({ Work: { icon: "star", colour: "blue" } });
    now = changeFolderStyles(now, { path: "Work", choice: { colour: null } });
    expect(plain(now)).toEqual({ Work: { icon: "star" } });
    expect(changeFolderStyles(now, { path: "Work", choice: { icon: null } }).size).toBe(0);
  });

  const before = styles({
    Work: { icon: "star" },
    "Work/Deep": { colour: "red" },
    Workshop: { icon: "wrench" },
    "Old/Work": { colour: "pink" },
    "Old/Work/Gone": { colour: "green" },
  });

  it("a moved folder takes what is in it along, over whatever was once at the new path", () => {
    expect(plain(changeFolderStyles(before, { moved: ["Work", "Old/Work"] }))).toEqual({
      Workshop: { icon: "wrench" },
      "Old/Work": { icon: "star" },
      "Old/Work/Deep": { colour: "red" },
    });
    // Moved plain, it does not take on an earlier folder's.
    expect(
      plain(changeFolderStyles(before, { moved: ["Plain", "Old/Work"] }))["Old/Work"],
    ).toBeUndefined();
    // Capitals alone.
    expect(plain(changeFolderStyles(before, { moved: ["Work", "work"] })).work).toEqual({
      icon: "star",
    });
  });

  it("a copy looks as its original does, which keeps its own", () => {
    const after = plain(changeFolderStyles(before, { copied: ["Work", "Work (copy)"] }));
    expect(after).toMatchObject({
      Work: { icon: "star" },
      "Work (copy)": { icon: "star" },
      "Work (copy)/Deep": { colour: "red" },
    });
  });

  it("a deleted folder is forgotten with what was in it, and only that", () => {
    expect([...changeFolderStyles(before, { removed: "Work" }).keys()]).toEqual([
      "Workshop",
      "Old/Work",
      "Old/Work/Gone",
    ]);
  });
});

describe("two devices' changes made one", () => {
  const base = styles({ Work: { icon: "star", colour: "blue" }, Home: { colour: "red" } });

  it("keeps an icon changed on one side and a colour on the other, and a default either chose", () => {
    const here = styles({ Work: { icon: "house", colour: "blue" }, New: { icon: "gift" } });
    const there = styles({ Work: { icon: "star" }, Home: { colour: "red" } });
    expect(plain(mergeFolderStyles(base, here, there))).toEqual({
      Work: { icon: "house" },
      New: { icon: "gift" },
    });
  });

  it("takes Dropbox's where both changed the same part, or nothing says which did", () => {
    const here = styles({ Work: { icon: "house", colour: "pink" } });
    const there = styles({ Work: { icon: "car", colour: "blue" }, Home: { colour: "red" } });
    expect(plain(mergeFolderStyles(base, here, there))).toEqual({
      Work: { icon: "car", colour: "pink" },
    });
    expect(plain(mergeFolderStyles(null, here, there))).toEqual({
      Work: { icon: "car", colour: "blue" },
      Home: { colour: "red" },
    });
  });

  it("merged again with the same other side, comes to the same", () => {
    const here = styles({ Work: { icon: "house" }, New: { colour: "green" } });
    const there = styles({ Work: { icon: "car", colour: "blue" }, Home: { icon: "leaf" } });
    for (const b of [base, null]) {
      const once = mergeFolderStyles(b, here, there);
      expect(serializeFolderStyles(mergeFolderStyles(b, once, there))).toBe(
        serializeFolderStyles(once),
      );
    }
  });
});

it("offers eight colours and four rows of six icons, the default first", () => {
  expect(FOLDER_COLOURS).toHaveLength(8);
  expect(FOLDER_ICONS).toHaveLength(24);
  expect([FOLDER_COLOURS[0].id, FOLDER_ICONS[0].id]).toEqual([null, null]);
});
