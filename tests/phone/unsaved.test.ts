import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPhoneVault } from "../../src/phone/phoneVault";
import { anyUnsaved } from "../../src/phone/unsaved";
import type { Note } from "../../src/types/notes";
import { conflictCopyTitle } from "../../src/utils/conflictCopy";
import { markdownToBlocks } from "../../src/utils/markdown";
import { fakeFolderAccess } from "./folderMemory";
import { folderFiles } from "../../src/phone/folderFiles";
import { memoryFiles } from "./memoryFiles";
import { routedFiles } from "../../src/phone/routedFiles";

/**
 * Typing whose saves fail, across a restart: kept in the app's own storage
 * while the window has it, and put back by the next start, never over text
 * that is not the note's own.
 */
const bytes = (text: string) => new TextEncoder().encode(text);
const COPY = conflictCopyTitle("Shopping");

/** One phone: its private storage lives on, and each start may find another folder. */
function phone(failOn?: (op: string, name: string) => boolean) {
  const priv = memoryFiles();
  let folder = fakeFolderAccess({ priv, failOn });
  const start = async () => {
    const files = routedFiles(
      priv,
      folderFiles({ tree: "tree", root: "root" }, priv, folder.plugin),
      "vault",
    );
    await files.recover("vault");
    const vault = createPhoneVault(files);
    const done = await vault.putBackUnsaved();
    return { vault, done, notes: Object.values(await vault.api.readAllNotes()) };
  };
  return {
    priv,
    start,
    /** The folder's notes, path → text. */
    holds: () =>
      Object.fromEntries(
        [...folder.snapshot()]
          .filter(([path, v]) => v !== "dir" && path.endsWith(".md"))
          .map(([path, v]) => [path, new TextDecoder().decode(v as Uint8Array)]),
      ),
    put: (path: string, text: string) => folder.outside.put(path, bytes(text)),
    lose: () => folder.outside.lose(),
    /** The folder chosen again, holding `files`. */
    choose: (files: Record<string, string>) => {
      folder = fakeFolderAccess({ priv });
      for (const [path, text] of Object.entries(files)) folder.outside.put(path, bytes(text));
    },
  };
}
const typed = (note: Note, text: string, title = note.title): Note => ({
  ...note,
  title,
  content: { title, blocks: markdownToBlocks(text) },
});

describe("typing that couldn't be saved", () => {
  beforeEach(() => vi.spyOn(console, "error").mockImplementation(() => {}));
  afterEach(() => vi.restoreAllMocks());

  /** "Shopping" typed into as the folder goes: its save fails, and the window hands it over. */
  const lostWhileTyping = async (clash = false) => {
    const p = phone();
    p.put("Shopping.md", "Milk\n");
    const { vault, notes } = await p.start();
    const note = typed(notes[0], "Milk and eggs\n");
    p.lose();
    await expect(vault.api.writeNote(note)).rejects.toThrow();
    await vault.api.keepUnsaved([{ note, clash }]);
    return { p, vault, note };
  };

  it("goes back into its note, the same note, when the folder is chosen again", async () => {
    const { p, note } = await lostWhileTyping();
    expect(await anyUnsaved(p.priv)).toBe(true);
    p.choose({ "Shopping.md": "Milk\n" });
    const { done, notes } = await p.start();
    expect(done).toEqual({ back: ["Shopping"], copies: [], left: 0 });
    expect(p.holds()).toEqual({ "Shopping.md": "Milk and eggs\n" });
    expect(notes.map((n) => n.id)).toEqual([note.id]);
    // Once: the next start has nothing to put back, over whatever was written since.
    expect(await anyUnsaved(p.priv)).toBe(false);
    p.put("Shopping.md", "Later\n");
    expect((await p.start()).done).toEqual({ back: [], copies: [], left: 0 });
    expect(p.holds()).toEqual({ "Shopping.md": "Later\n" });
  });

  it("stands beside a note that changed meanwhile, never over it", async () => {
    const { p } = await lostWhileTyping();
    p.choose({ "Shopping.md": "Bread\n" });
    const { done } = await p.start();
    expect(done).toEqual({ back: [], copies: [COPY], left: 0 });
    expect(p.holds()).toEqual({ "Shopping.md": "Bread\n", [`${COPY}.md`]: "Milk and eggs\n" });
  });

  // The window had found the clash and could not write its copy: the vault's
  // last read is the other version, which must not pass for the text typed over.
  it("stands beside a version the window already knew was someone else's", async () => {
    const { p } = await lostWhileTyping(true);
    p.choose({ "Shopping.md": "Milk\n" });
    expect((await p.start()).done.copies).toEqual([COPY]);
    expect(p.holds()["Shopping.md"]).toBe("Milk\n");
  });

  it("is written again where its note is gone, as in an empty folder", async () => {
    const { p } = await lostWhileTyping();
    p.choose({});
    expect((await p.start()).done.back).toEqual(["Shopping"]);
    expect(p.holds()).toEqual({ "Shopping.md": "Milk and eggs\n" });
  });

  it("carries a rename that was not saved either", async () => {
    const { p, vault, note } = await lostWhileTyping();
    await vault.api.keepUnsaved([{ note: typed(note, "Milk and eggs\n", "Food"), clash: false }]);
    p.choose({ "Shopping.md": "Milk\n" });
    expect((await p.start()).done.back).toEqual(["Food"]);
    expect(p.holds()).toEqual({ "Food.md": "Milk and eggs\n" });
  });

  it("is kept as last handed over, and dropped once it is saved after all", async () => {
    const { p, vault, note } = await lostWhileTyping();
    await vault.api.keepUnsaved([{ note: typed(note, "Milk, eggs, tea\n"), clash: false }]);
    expect([...p.priv.store.keys()].filter((k) => /^unsaved\/.+/.test(k))).toHaveLength(1);
    await vault.api.keepUnsaved([]);
    expect(await anyUnsaved(p.priv)).toBe(false);
  });

  it("makes a new note's first save one note, though half of it reached the folder", async () => {
    let fail = true;
    const p = phone((op, name) => op === "write" && name === "New.md" && fail);
    const { vault } = await p.start();
    const note = typed({ id: "note-1", title: "New", folder: null } as Note, "First words\n");
    await expect(vault.api.writeNote(note)).rejects.toThrow();
    fail = false;
    await vault.api.keepUnsaved([{ note: typed(note, "First words and more\n"), clash: false }]);
    const { done, notes } = await p.start();
    expect(done.back).toEqual(["New"]);
    expect(p.holds()).toEqual({ "New.md": "First words and more\n" });
    expect(notes.map((n) => n.id)).toEqual(["note-1"]);
  });

  it("waits for another start when it can't be put back, and a save of its note doesn't drop it", async () => {
    const { p, note } = await lostWhileTyping();
    // Found again, but it takes no writes.
    p.choose({ "Shopping.md": "Milk\n" });
    const write = p.priv.write;
    p.priv.write = async (path, data) => {
      if (path.startsWith("journal/")) throw new Error("no room");
      return write(path, data);
    };
    const { vault, done } = await p.start();
    expect(done).toEqual({ back: [], copies: [], left: 1 });
    p.priv.write = write;
    await vault.api.writeNote(typed(note, "Bread\n"));
    await vault.api.keepUnsaved([]);
    expect((await p.start()).done.copies).toEqual([COPY]);
    expect(p.holds()).toEqual({ "Shopping.md": "Bread\n", [`${COPY}.md`]: "Milk and eggs\n" });
  });
});
