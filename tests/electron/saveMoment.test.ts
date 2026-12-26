/**
 * What another app does to a file in the moment a save lands: after the new
 * file is swapped in, before the save has noted which file that is and what
 * it is called. A rename is followed, a delete is a delete, a replacement is
 * an outside edit, and no name but the file's own is ever taken.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const handlers: Record<string, (event: unknown, arg: unknown) => unknown> = {};
vi.mock("electron", () => ({
  app: { getPath: vi.fn(() => "/tmp") },
  ipcMain: {
    handle: (channel: string, fn: (event: unknown, arg: unknown) => unknown) => {
      handlers[channel] = fn;
    },
  },
  dialog: {},
  shell: {},
  clipboard: {},
  nativeImage: {},
  ClipboardItem: class {},
}));

const { getIdIndex, readAllNotes, registerNoteFileIPC, relocateNote, setIndexDir } = await import(
  "../../electron/noteFileManager.js"
);
const { openOutsideNote, resetOutsideNotes, writeOutsideNote } = await import(
  "../../electron/outsideNotes"
);
const { createFolder } = await import("../../electron/folders");
const { writeFileAtomic } = await import("../../electron/atomicWrite");
const { fileIdentity } = await import("../../electron/vaultFs");

// Simulated: the kind of name Windows can answer with for a file deleted while
// it is held open. No test here makes Windows itself give it.
const DELETED_NAME = "/$Extend/$Deleted/00480000000FFA407F2C5BAD";

let dir: string;
let indexDir: string;
/** Run once, the moment a save has landed: `write-note` claims its bytes then. */
let onLanded: (() => void) | null = null;
registerNoteFileIPC(
  () => null,
  () => dir,
  {
    claimWrite: () => {
      const run = onLanded;
      onLanded = null;
      run?.();
    },
    claimUnlink: () => {},
    releaseUnlinkClaim: () => {},
  },
);

const file = (name: string) => path.join(dir, name);
const files = () =>
  Object.fromEntries(
    fs
      .readdirSync(dir)
      .sort()
      .map((f) => [f, fs.readFileSync(file(f), "utf-8")]),
  );
const save = (title: string, text: string, id = "n1") =>
  handlers["write-note"](null, {
    id,
    title,
    folder: null,
    content: { title, blocks: [{ id: "b1", type: "p", text }] },
  }) as { title: string; stale?: boolean };

beforeEach(() => {
  dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "moment-")));
  indexDir = fs.mkdtempSync(path.join(os.tmpdir(), "moment-index-"));
  setIndexDir(indexDir);
  readAllNotes(dir);
  onLanded = null;
});
afterEach(() => {
  vi.restoreAllMocks();
  resetOutsideNotes();
  fs.rmSync(dir, { recursive: true, force: true });
  fs.rmSync(indexDir, { recursive: true, force: true });
});

describe("the file changed outside the moment a save landed", () => {
  it("renamed: the next save follows it", () => {
    save("Alpha", "One.");
    onLanded = () => fs.renameSync(file("Alpha.md"), file("Moved.md"));
    save("Alpha", "One. Two.");
    expect(save("Alpha", "One. Two. Three.").title).toBe("Moved");
    expect(files()).toEqual({ "Moved.md": "One. Two. Three." });
  });

  it("renamed again after a rename that left the text alone: still followed", () => {
    save("Alpha", "One.");
    onLanded = () => fs.renameSync(file("Beta.md"), file("Moved.md"));
    save("Beta", "One.");
    expect(save("Beta", "One. Two.").title).toBe("Moved");
    expect(files()).toEqual({ "Moved.md": "One. Two." });
  });

  it("renamed, and its old name taken for a moment by an identical copy: still followed", () => {
    save("Alpha", "One.");
    onLanded = () => {
      fs.renameSync(file("Alpha.md"), file("Moved.md"));
      fs.writeFileSync(file("Alpha.md"), "One. Two.");
    };
    save("Alpha", "One. Two.");
    fs.unlinkSync(file("Alpha.md"));
    expect(relocateNote(file("Alpha.md"), dir)?.note).toMatchObject({ id: "n1", title: "Moved" });
  });

  it("deleted: nothing is taken for it", () => {
    fs.writeFileSync(file("Other.md"), "Other.");
    save("Alpha", "One.");
    onLanded = () => fs.unlinkSync(file("Alpha.md"));
    expect(save("Alpha", "One. Two.").title).toBe("Alpha");
    expect(relocateNote(file("Alpha.md"), dir)).toBeNull();
    expect(files()).toEqual({ "Other.md": "Other." });
  });

  it("replaced: the next save is refused, the other version left alone", () => {
    save("Alpha", "One.");
    onLanded = () => {
      fs.writeFileSync(file("theirs.tmp"), "Theirs.");
      fs.renameSync(file("theirs.tmp"), file("Alpha.md"));
    };
    save("Alpha", "One. Two.");
    expect(save("Alpha", "One. Two. Three.").stale).toBe(true);
    expect(files()).toEqual({ "Alpha.md": "Theirs." });
  });

  it("a note outside every location, renamed: the next save follows it", () => {
    fs.writeFileSync(file("Loose.md"), "One.");
    const { note } = openOutsideNote(file("Loose.md"));
    if (!note) throw new Error("not opened");
    const rename = fs.renameSync;
    vi.spyOn(fs, "renameSync").mockImplementationOnce((from, to) => {
      rename(from, to);
      rename(to, file("Moved.md"));
    });
    const edit = (text: string) => ({
      ...note,
      content: { ...note.content, blocks: [{ ...note.content.blocks[0], text }] },
    });
    writeOutsideNote(edit("One. Two."));
    expect(writeOutsideNote(edit("One. Two. Three."))).toMatchObject({ title: "Moved" });
    expect(files()).toEqual({ "Moved.md": "One. Two. Three." });
  });
});

describe("the identity a write answers with", () => {
  it("is the file's that landed", () => {
    expect(writeFileAtomic(file("A.md"), "One.")).toBe(fileIdentity(file("A.md")));
  });

  it("a write that fails leaves the note's file, and no temp file", () => {
    save("Alpha", "One.");
    vi.spyOn(fs, "fsyncSync").mockImplementationOnce(() => {
      throw new Error("disk full");
    });
    expect(() => save("Alpha", "One. Two.")).toThrow("disk full");
    expect(files()).toEqual({ "Alpha.md": "One." });
    expect(save("Alpha", "One. Two.").stale).toBeUndefined();
  });
});

describe("the name read back from the disk", () => {
  /** What the system answers when asked the name of `name`. */
  const answer = (reply: string, before = () => {}) =>
    vi.spyOn(fs.realpathSync, "native").mockImplementationOnce(() => {
      before();
      return reply;
    });

  it("is never a stranger's, as a file deleted while it is asked for can answer", () => {
    save("Alpha", "One.");
    answer(DELETED_NAME, () => fs.unlinkSync(file("Alpha.md")));
    expect(save("Alpha", "One. Two.").title).toBe("Alpha");
    expect(getIdIndex().n1).toBe("Alpha.md");
  });

  it("is taken when only its case or the spelling of an accent differs", () => {
    answer(file("ALPHA.md"));
    expect(save("Alpha", "One.").title).toBe("ALPHA");
    answer(file("Cafe\u0301.md"));
    expect(save("Caf\u00e9", "One.", "n2").title).toBe("Cafe\u0301");
    answer(file("Stra\u00dfe.md"));
    expect(save("STRASSE", "One.", "n3").title).toBe("Stra\u00dfe");
  });

  it("is never a stranger's for a note outside every location, or a folder", () => {
    fs.writeFileSync(file("Loose.md"), "One.");
    const { note } = openOutsideNote(file("Loose.md"));
    if (!note) throw new Error("not opened");
    answer(DELETED_NAME);
    expect(writeOutsideNote(note)).toMatchObject({ title: "Loose" });
    answer(DELETED_NAME);
    expect(createFolder(dir, "Work")).toEqual({ path: "Work" });
  });
});
