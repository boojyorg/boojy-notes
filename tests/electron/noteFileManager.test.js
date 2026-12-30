import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// noteFileManager imports electron at module level; only the pure fs helpers are under test
vi.mock("electron", () => ({
  ipcMain: { handle: vi.fn() },
  dialog: {},
  shell: {},
  clipboard: {},
  nativeImage: {},
}));

const {
  readAllNotes,
  setIndexDir,
  indexPath,
  getIdIndex,
  loadIndex,
  saveIndex,
  parseNoteFile,
  versionsTaken,
} = await import("../../electron/noteFileManager.js");
const { fileIdentity } = await import("../../electron/vaultFs");

let notesDir;
let indexDir;

beforeEach(() => {
  notesDir = fs.mkdtempSync(path.join(os.tmpdir(), "boojy-test-"));
  indexDir = fs.mkdtempSync(path.join(os.tmpdir(), "boojy-index-"));
  setIndexDir(indexDir);
});

afterEach(() => {
  fs.rmSync(notesDir, { recursive: true, force: true });
  fs.rmSync(indexDir, { recursive: true, force: true });
});

describe("readAllNotes — file mtime", () => {
  // Without this, `Note.lastModified` stays the phantom it was for months:
  // declared in the types, read by search.js as a tiebreak, never written. It
  // is what gives "Most recent" meaningful order on a vault Boojy has never
  // opened before, and what lets an edit made in another app count as recent.
  it("stamps each note with its file's modified time", () => {
    const filePath = path.join(notesDir, "Note.md");
    fs.writeFileSync(filePath, "# Hi", "utf-8");
    const mtime = Math.round(fs.statSync(filePath).mtimeMs);

    const note = Object.values(readAllNotes(notesDir))[0];

    expect(note.lastModified).toBe(mtime);
  });

  it("orders older and newer files apart", () => {
    const older = path.join(notesDir, "Older.md");
    const newer = path.join(notesDir, "Newer.md");
    fs.writeFileSync(older, "old", "utf-8");
    fs.writeFileSync(newer, "new", "utf-8");
    // Set explicit mtimes so the assertion can't depend on filesystem timing.
    fs.utimesSync(older, new Date(1_600_000_000_000), new Date(1_600_000_000_000));
    fs.utimesSync(newer, new Date(1_700_000_000_000), new Date(1_700_000_000_000));

    const byTitle = Object.fromEntries(
      Object.values(readAllNotes(notesDir)).map((n) => [n.title, n.lastModified]),
    );

    expect(byTitle.Newer).toBeGreaterThan(byTitle.Older);
    expect(byTitle.Older).toBe(1_600_000_000_000);
  });

  it("still reports a time for a file it only read, never wrote", () => {
    const filePath = path.join(notesDir, "Untouched.md");
    fs.writeFileSync(filePath, "---\ntags: [x]\n---\nbody", "utf-8");
    const before = fs.statSync(filePath).mtimeMs;

    const note = Object.values(readAllNotes(notesDir))[0];

    expect(note.lastModified).toBeGreaterThan(0);
    expect(fs.statSync(filePath).mtimeMs).toBe(before);
  });
});

describe("readAllNotes — reading never modifies files on disk", () => {
  it("leaves a file with third-party (Obsidian-style) frontmatter byte-identical", () => {
    const md =
      "---\naliases: [JS, ECMAScript]\ntags: [programming]\ncreated: 2024-01-15\n---\n# My Note\nContent here.";
    const filePath = path.join(notesDir, "My Note.md");
    fs.writeFileSync(filePath, md, "utf-8");

    const notes = readAllNotes(notesDir);

    expect(fs.readFileSync(filePath, "utf-8")).toBe(md);
    const note = Object.values(notes)[0];
    expect(note.content.blocks[0].type).toBe("frontmatter");
    expect(note.content.blocks[0].text).toBe(
      "aliases: [JS, ECMAScript]\ntags: [programming]\ncreated: 2024-01-15",
    );
  });

  it("does not treat a custom (non-Boojy) `id:` frontmatter key as a legacy Boojy ID", () => {
    const md = "---\nid: my-custom-id\ntags: [x]\n---\nBody.";
    const filePath = path.join(notesDir, "Custom.md");
    fs.writeFileSync(filePath, md, "utf-8");

    const notes = readAllNotes(notesDir);
    const note = Object.values(notes)[0];

    expect(fs.readFileSync(filePath, "utf-8")).toBe(md);
    expect(note.id).not.toBe("my-custom-id");
    expect(note.content.blocks[0].type).toBe("frontmatter");
  });

  it("creates nothing inside the vault — the ID index lives in userData", () => {
    fs.writeFileSync(path.join(notesDir, "a.md"), "---\ntags: [t]\n---\nA", "utf-8");
    fs.writeFileSync(path.join(notesDir, "b.md"), "Plain note", "utf-8");

    readAllNotes(notesDir);

    expect(fs.readdirSync(notesDir).sort()).toEqual(["a.md", "b.md"]);
    expect(fs.existsSync(indexPath(notesDir))).toBe(true);
  });

  it("does not rewrite the index file when a rescan changes nothing", () => {
    fs.writeFileSync(path.join(notesDir, "a.md"), "A", "utf-8");

    readAllNotes(notesDir);
    const before = fs.statSync(indexPath(notesDir));

    readAllNotes(notesDir);
    const after = fs.statSync(indexPath(notesDir));

    // An atomic rewrite would replace the inode; an untouched file keeps it
    expect(after.ino).toBe(before.ino);
    expect(after.mtimeMs).toBe(before.mtimeMs);
  });
});

describe("pick-file IPC — oversized files", () => {
  it("warns and returns null for a file over 100 MB instead of reading it", async () => {
    const { ipcMain, dialog } = await import("electron");
    const { registerNoteFileIPC } = await import("../../electron/noteFileManager.js");
    registerNoteFileIPC(
      () => ({}),
      () => notesDir,
      { claimWrite: () => {}, claimUnlink: () => {}, releaseUnlinkClaim: () => {} },
    );
    const handler = ipcMain.handle.mock.calls.find(([channel]) => channel === "pick-file")[1];

    // A sparse file: reports 101 MB to stat without writing 101 MB to disk.
    const big = path.join(notesDir, "huge.bin");
    fs.writeFileSync(big, "");
    fs.truncateSync(big, 101 * 1024 * 1024);
    dialog.showOpenDialog = vi.fn(async () => ({ canceled: false, filePaths: [big] }));
    dialog.showMessageBoxSync = vi.fn();

    // This path used to call `require("electron")` inside an ES module, so the
    // guard threw ReferenceError instead of showing the warning.
    await expect(handler()).resolves.toBeNull();
    expect(dialog.showMessageBoxSync).toHaveBeenCalledTimes(1);
    expect(dialog.showMessageBoxSync.mock.calls[0][1].message).toBe("File too large");

    // The image picker is the same picker, limit included: it had none.
    const image = ipcMain.handle.mock.calls.find(([channel]) => channel === "pick-image-file")[1];
    await expect(image()).resolves.toBeNull();
    expect(dialog.showMessageBoxSync).toHaveBeenCalledTimes(2);
  });
});

// ─── Title is filename: the write path reports the name the file really got ───

describe("ensureUniqueFilePath — a note's own file is not a collision", () => {
  it("returns the own path even though a file exists there", async () => {
    const { ensureUniqueFilePath } = await import("../../electron/noteFileManager.js");
    const own = path.join(notesDir, "Meeting notes-2.md");
    const namesake = path.join(notesDir, "Meeting notes.md");
    fs.writeFileSync(namesake, "theirs", "utf-8");
    fs.writeFileSync(own, "mine", "utf-8");

    // Requested name is taken by the namesake; the first free suffix is the
    // note's own file, so that is where it stays — not `-3`.
    expect(ensureUniqueFilePath(namesake, own)).toBe(own);
    // With no own path (a brand-new note), the same request skips both.
    expect(ensureUniqueFilePath(namesake)).toBe(path.join(notesDir, "Meeting notes-3.md"));
    // A free requested name is used as is.
    expect(ensureUniqueFilePath(path.join(notesDir, "Free.md"), own)).toBe(
      path.join(notesDir, "Free.md"),
    );
  });
});

describe("write-note — the returned title is the basename on disk", () => {
  let writeNote;
  // Taken once at registration: Vitest 5 clears a mock's calls between tests.
  let handler;

  beforeEach(async () => {
    const { ipcMain } = await import("electron");
    const { registerNoteFileIPC } = await import("../../electron/noteFileManager.js");
    if (!handler) {
      registerNoteFileIPC(
        () => null,
        () => notesDir,
        { claimWrite: () => {}, claimUnlink: () => {}, releaseUnlinkClaim: () => {} },
      );
      handler = ipcMain.handle.mock.calls.find(([name]) => name === "write-note")[1];
    }
    writeNote = (note) => handler(null, note);
    readAllNotes(notesDir); // load (an empty) index for this vault
  });

  const note = (id, title, folder = null, text = "body") => ({
    id,
    title,
    folder,
    content: { title, blocks: [{ id: "b1", type: "p", text }] },
  });

  // A paragraph pasted into the name failed every save (2026-09-24): no file
  // system takes a 1,000-character name. The file takes the name cut to
  // MAX_NAME_BYTES, and the write answers with it, which the field adopts.
  it("cuts a name too long for a file, never inside a character, and answers with the cut name", async () => {
    const { MAX_NAME_BYTES } = await import("../../electron/noteFileManager.js");
    const long = `Plan ${"é🙂".repeat(200)}`;
    const written = writeNote(note("n-long", long));
    expect(written.title.length).toBeGreaterThan(10);
    expect(Buffer.byteLength(written.title, "utf8")).toBeLessThanOrEqual(MAX_NAME_BYTES);
    expect(long.startsWith(written.title)).toBe(true);
    expect(written.title).not.toMatch(/\uFFFD/);
    expect(fs.existsSync(path.join(notesDir, `${written.title}.md`))).toBe(true);
    // A name within the limit is untouched.
    expect(writeNote(note("n-short", "Short name")).title).toBe("Short name");
  });

  // A save never lands over bytes the app has not seen (2026-09-15). The
  // watcher reports an outside write only once the file has settled, so a
  // save inside that window wrote over it and the event was then dropped as
  // the save's own echo. The write is refused and the disk version handed
  // back as the outside change it is; once the window says it has taken that
  // version, the next write goes through.
  it("refuses to write over a file that changed since the app last saw it, and hands back the disk version", () => {
    const alpha = path.join(notesDir, "Alpha.md");
    writeNote(note("n-stale", "Alpha", null, "Alpha body."));
    fs.writeFileSync(alpha, "Alpha body.\nTheirs, from outside.\n", "utf-8");

    const refused = writeNote(note("n-stale", "Alpha", null, "Alpha body. mine"));
    expect(refused.stale).toBe(true);
    expect(refused.note.id).toBe("n-stale");
    expect(refused.note.content.blocks.map((b) => b.text)).toEqual([
      "Alpha body.\nTheirs, from outside.",
      "",
    ]);
    expect(fs.readFileSync(alpha, "utf-8")).toBe("Alpha body.\nTheirs, from outside.\n");

    // Handed over is not taken: the window may still be keeping its own text.
    expect(writeNote(note("n-stale", "Alpha", null, "Alpha body. mine")).stale).toBe(true);
    versionsTaken([["n-stale", refused.note._version]]);
    const written = writeNote(note("n-stale", "Alpha", null, "Alpha body. mine"));
    expect(written.stale).toBeUndefined();
    expect(written.title).toBe("Alpha");
    expect(fs.readFileSync(alpha, "utf-8")).toBe("Alpha body. mine");
  });

  // Counted as seen, a read of an outside edit let a save of the older text go
  // over it with nothing said (2026-12-26).
  it("no read of its own counts as the window taking an outside edit", () => {
    const alpha = path.join(notesDir, "Alpha.md");
    writeNote(note("n-read", "Alpha", null, "Mine."));
    fs.writeFileSync(alpha, "Theirs.\n", "utf-8");
    const reread = readAllNotes(notesDir)["n-read"]; // the re-read after an outside delete
    const watched = parseNoteFile(alpha, notesDir); // the watcher's
    expect(watched._version).toBe(reread._version);

    expect(writeNote(note("n-read", "Alpha", null, "Mine. More.")).stale).toBe(true);
    expect(fs.readFileSync(alpha, "utf-8")).toBe("Theirs.\n");

    // An edit made after the version taken is refused in its turn.
    versionsTaken([["n-read", reread._version]]);
    fs.writeFileSync(alpha, "Theirs again.\n", "utf-8");
    readAllNotes(notesDir);
    expect(writeNote(note("n-read", "Alpha", null, "Theirs. More.")).stale).toBe(true);
    expect(fs.readFileSync(alpha, "utf-8")).toBe("Theirs again.\n");
  });

  it("an edit landing while the save is written is refused, not written over", () => {
    const alpha = path.join(notesDir, "Alpha.md");
    writeNote(note("n-mid", "Alpha", null, "Mine."));
    const fsync = vi.spyOn(fs, "fsyncSync").mockImplementationOnce(() => {
      fs.writeFileSync(alpha, "Theirs.\n", "utf-8");
    });
    const result = writeNote(note("n-mid", "Alpha", null, "Mine. More."));
    fsync.mockRestore();
    expect(result.stale).toBe(true);
    expect(fs.readFileSync(alpha, "utf-8")).toBe("Theirs.\n");
    expect(fs.readdirSync(notesDir).filter((f) => f.endsWith(".tmp"))).toEqual([]);
  });

  it("a rename away from a file that changed since is refused too, and nothing moves", () => {
    writeNote(note("n-stale-rename", "Plan", null, "Plan body."));
    fs.writeFileSync(path.join(notesDir, "Plan.md"), "Plan body.\nTheirs.\n", "utf-8");
    const refused = writeNote(note("n-stale-rename", "Plan renamed", null, "Plan body."));
    expect(refused.stale).toBe(true);
    expect(fs.existsSync(path.join(notesDir, "Plan.md"))).toBe(true);
    expect(fs.existsSync(path.join(notesDir, "Plan renamed.md"))).toBe(false);
  });

  it("suffixes a namesake and keeps that suffix on every later save", () => {
    fs.mkdirSync(path.join(notesDir, "Work"));
    fs.writeFileSync(path.join(notesDir, "Work", "Meeting notes.md"), "theirs", "utf-8");
    readAllNotes(notesDir); // the namesake is indexed as another note

    const moved = note("note-moved", "Meeting notes", "Work", "mine");
    const first = writeNote(moved);
    expect(first.title).toBe("Meeting notes-2");
    expect(first.filePath).toBe(path.join(notesDir, "Work", "Meeting notes-2.md"));

    // The renderer has not adopted the name yet (or was undone): the same
    // request must land on the same file, never bounce between -2 and -3.
    for (let i = 0; i < 3; i++) {
      const again = writeNote({ ...moved, content: { ...moved.content, blocks: [] } });
      expect(again.filePath, `save ${i + 2}`).toBe(first.filePath);
      expect(again.title, `save ${i + 2}`).toBe("Meeting notes-2");
    }
    expect(fs.readdirSync(path.join(notesDir, "Work")).sort()).toEqual([
      "Meeting notes-2.md",
      "Meeting notes.md",
    ]);
    expect(fs.readFileSync(path.join(notesDir, "Work", "Meeting notes.md"), "utf-8")).toBe(
      "theirs",
    );
  });

  it("reports the sanitised and trimmed name, and Untitled for a blank one", () => {
    expect(writeNote(note("n-sanitised", "Notes: a/b?")).title).toBe("Notes_ a_b_");
    expect(writeNote(note("n-trimmed", "  Padded  ")).title).toBe("Padded");
    expect(writeNote(note("n-blank", "")).title).toBe("Untitled");
    expect(writeNote(note("n-blank-2", "   ")).title).toBe("Untitled-2");
    expect(fs.readdirSync(notesDir).sort()).toEqual([
      "Notes_ a_b_.md",
      "Padded.md",
      "Untitled-2.md",
      "Untitled.md",
    ]);
  });

  it("never hides a note from its own walk: a leading dot becomes an underscore", () => {
    // `.env.md` was written fine, then skipped by the vault walk, the folder
    // walk and the watcher alike, so the note vanished at the next restart.
    expect(writeNote(note("n-dot", ".env")).title).toBe("_env");
    expect(writeNote(note("n-dot-padded", "  .archive  ")).title).toBe("_archive");
    expect(writeNote(note("n-dots", "..")).title).toBe("_.");
    expect(writeNote(note("n-dot-only", ".")).title).toBe("_");
    // Ordinary names are untouched, dots inside them included.
    expect(writeNote(note("n-inner-dot", "v1.2 notes")).title).toBe("v1.2 notes");
    const onDisk = fs.readdirSync(notesDir).sort();
    expect(onDisk).toEqual(["_..md", "_.md", "_archive.md", "_env.md", "v1.2 notes.md"]);
    expect(
      Object.values(readAllNotes(notesDir))
        .map((n) => n.title)
        .sort(),
    ).toEqual(["_", "_.", "_archive", "_env", "v1.2 notes"]);
  });

  // Review 2026-09-07 §2.3. A name the app makes is sanitised; a name the disk
  // already holds is kept. Before this every folder segment and the title went
  // through the sanitiser on every save, so a note in a Finder-made
  // `Work: Client` was written to a new `Work_ Client` and the original
  // unlinked, while the renderer kept `folder: "Work: Client"`; a pre-existing
  // `Why?.md` became `Why_.md` on its first edit. Names the sanitiser rewrites
  // are not creatable on Windows, so these run where the disk can hold them.
  const finderNames = it.skipIf(process.platform === "win32");

  finderNames("keeps a note where the disk holds it, however the sanitiser would spell it", () => {
    fs.mkdirSync(path.join(notesDir, "Work: Client"));
    fs.mkdirSync(path.join(notesDir, "Draft "));
    fs.writeFileSync(path.join(notesDir, "Work: Client", "Why?.md"), "theirs", "utf-8");
    fs.writeFileSync(path.join(notesDir, "Draft ", "Plan.md"), "plan", "utf-8");
    const byTitle = Object.fromEntries(
      Object.values(readAllNotes(notesDir)).map((n) => [n.title, n]),
    );
    expect(byTitle["Why?"].folder).toBe("Work: Client");

    const saved = writeNote(note(byTitle["Why?"].id, "Why?", "Work: Client", "edited"));
    writeNote(note(byTitle.Plan.id, "Plan", "Draft ", "edited"));

    expect(saved).toEqual({
      filePath: path.join(notesDir, "Work: Client", "Why?.md"),
      title: "Why?",
      file: fileIdentity(path.join(notesDir, "Work: Client", "Why?.md")),
    });
    expect(fs.readFileSync(path.join(notesDir, "Work: Client", "Why?.md"), "utf-8")).toBe("edited");
    expect(fs.readFileSync(path.join(notesDir, "Draft ", "Plan.md"), "utf-8")).toBe("edited");
    expect(fs.readdirSync(notesDir).sort()).toEqual(["Draft ", "Work: Client"]);
    expect(fs.readdirSync(path.join(notesDir, "Work: Client"))).toEqual(["Why?.md"]);
  });

  finderNames(
    "files a note into a folder as the disk spells it, and still sanitises a new title",
    () => {
      fs.mkdirSync(path.join(notesDir, "Work: Client"));
      fs.writeFileSync(path.join(notesDir, "Plan.md"), "plan", "utf-8");
      const id = Object.values(readAllNotes(notesDir))[0].id;

      // Moved into a folder that came from the folder walk: the directory is
      // the one the user made, not a sanitised twin beside it.
      const moved = writeNote(note(id, "Plan", "Work: Client", "plan"));
      expect(moved.filePath).toBe(path.join(notesDir, "Work: Client", "Plan.md"));
      expect(fs.existsSync(path.join(notesDir, "Plan.md"))).toBe(false);

      // A title the user typed is a name the app makes: sanitised, as ever.
      const renamed = writeNote(note(id, "Plan: v2?", "Work: Client", "plan"));
      expect(renamed.title).toBe("Plan_ v2_");
      expect(fs.readdirSync(path.join(notesDir, "Work: Client"))).toEqual(["Plan_ v2_.md"]);
      expect(fs.readdirSync(notesDir)).toEqual(["Work: Client"]);
    },
  );

  it("refuses a folder that is not inside the vault, and writes nothing", () => {
    expect(() => writeNote(note("n-escape", "Plan", "../outside"))).toThrow(/inside the vault/);
    expect(() => writeNote(note("n-abs", "Plan", path.dirname(notesDir)))).toThrow(
      /inside the vault/,
    );
    expect(fs.readdirSync(notesDir)).toEqual([]);
    expect(fs.existsSync(path.join(path.dirname(notesDir), "outside"))).toBe(false);
  });

  it("never overwrites a file it did not index", () => {
    // A file that appeared on disk between vault walks (no watcher in tests).
    fs.writeFileSync(path.join(notesDir, "Draft.md"), "someone else's", "utf-8");

    const result = writeNote(note("n-new", "Draft", null, "mine"));

    expect(result.title).toBe("Draft-2");
    expect(fs.readFileSync(path.join(notesDir, "Draft.md"), "utf-8")).toBe("someone else's");
    expect(fs.readFileSync(path.join(notesDir, "Draft-2.md"), "utf-8")).toBe("mine");
  });

  // Renaming "Mac" in Boojy (2026-10-15): the rename and then a rewrite of the
  // same bytes swapped a new file in, and Dropbox gave the note a new id.
  it("renames the file and writes nothing when the text is unchanged", () => {
    writeNote(note("n-ren", "Mac", null, "mine"));
    const before = fs.statSync(path.join(notesDir, "Mac.md"));

    writeNote(note("n-ren", "Macaroni", null, "mine"));
    writeNote(note("n-ren", "Macaroni", "Pasta", "mine"));

    const after = fs.statSync(path.join(notesDir, "Pasta", "Macaroni.md"));
    expect(after.ino).toBe(before.ino);
    expect(fs.readFileSync(path.join(notesDir, "Pasta", "Macaroni.md"), "utf-8")).toBe("mine");
    expect(fs.readdirSync(notesDir)).toEqual(["Pasta"]);
  });

  it("still says where the file was when the write after the rename failed and was retried", () => {
    writeNote(note("n-fail", "Old", null, "before"));
    // The note's own text fails to land; the index, saved after the rename, does not.
    const writeSync = fs.writeSync;
    const spy = vi.spyOn(fs, "writeSync").mockImplementation((fd, data, ...rest) => {
      if (Buffer.from(data).toString("utf-8") === "after") {
        throw new Error("ENOSPC: no space left on device");
      }
      return writeSync(fd, data, ...rest);
    });
    expect(() => writeNote(note("n-fail", "New", null, "after"))).toThrow("ENOSPC");
    spy.mockRestore();
    // The file is renamed already; the retry renames nothing.
    expect(fs.readdirSync(notesDir).filter((f) => f.endsWith(".md"))).toEqual(["New.md"]);
    const retried = writeNote(note("n-fail", "New", null, "after"));
    expect(retried.renamedFrom).toEqual({ title: "Old", folder: null });
    expect(fs.readFileSync(path.join(notesDir, "New.md"), "utf-8")).toBe("after");
    // Said once.
    expect(writeNote(note("n-fail", "New", null, "after again")).renamedFrom).toBeUndefined();
  });

  it("says a note's first write is its first, and no later one", () => {
    expect(writeNote(note("n-new", "Fresh", null, "text")).created).toBe(true);
    expect(writeNote(note("n-new", "Fresh", null, "more")).created).toBeUndefined();
    expect(writeNote(note("n-new", "Renamed", null, "more")).created).toBeUndefined();
  });

  it("says where the file was when the write renamed or moved it, and only then", () => {
    expect(writeNote(note("n-from", "Old", null, "text")).renamedFrom).toBeUndefined();
    expect(writeNote(note("n-from", "Old", null, "edited")).renamedFrom).toBeUndefined();
    expect(writeNote(note("n-from", "New", null, "edited")).renamedFrom).toEqual({
      title: "Old",
      folder: null,
    });
    expect(writeNote(note("n-from", "New", "Work/Deep", "edited")).renamedFrom).toEqual({
      title: "New",
      folder: null,
    });
    expect(writeNote(note("n-from", "Newer", "Work", "edited")).renamedFrom).toEqual({
      title: "New",
      folder: "Work/Deep",
    });
  });

  it("still writes the new text when a rename comes with an edit", () => {
    writeNote(note("n-ren2", "Old", null, "before"));

    writeNote(note("n-ren2", "New", null, "after"));

    expect(fs.readdirSync(notesDir)).toEqual(["New.md"]);
    expect(fs.readFileSync(path.join(notesDir, "New.md"), "utf-8")).toBe("after");
  });

  it("renames its own file when only the letter case changes", () => {
    const first = writeNote(note("n-case", "meeting", null, "mine"));
    expect(first.title).toBe("meeting");

    const renamed = writeNote(note("n-case", "Meeting", null, "mine"));

    // One file, under the new casing, with its content — on a case-insensitive
    // volume the old entry must be moved, not written over and then deleted.
    expect(renamed.title).toBe("Meeting");
    expect(fs.readdirSync(notesDir)).toEqual(["Meeting.md"]);
    expect(fs.readFileSync(path.join(notesDir, "Meeting.md"), "utf-8")).toBe("mine");
  });

  describe("a note the app named", () => {
    const auto = (id, title, folder = null, text = "") => ({
      ...note(id, title, folder, text),
      autoName: title,
    });

    it("is numbered past the names taken, never `-2`, in its own folder", () => {
      fs.writeFileSync(path.join(notesDir, "New note.md"), "theirs");
      fs.writeFileSync(path.join(notesDir, "New note 3.md"), "theirs too");
      expect(writeNote(auto("a", "New note")).title).toBe("New note 2");
      expect(writeNote(auto("b", "New note 2")).title).toBe("New note 4");
      expect(writeNote(auto("c", "New note", "Work")).title).toBe("New note");
      expect(fs.readFileSync(path.join(notesDir, "New note.md"), "utf-8")).toBe("theirs");
      expect(fs.readFileSync(path.join(notesDir, "New note 3.md"), "utf-8")).toBe("theirs too");
    });

    it("keeps its number on later saves, and in a folder where it is free", () => {
      writeNote(auto("a", "New note"));
      writeNote(auto("b", "New note 2"));
      fs.rmSync(path.join(notesDir, "New note.md"));
      expect(writeNote(auto("b", "New note 2", null, "text")).title).toBe("New note 2");
      expect(writeNote(auto("b", "New note 2", "Work", "text")).title).toBe("New note 2");
      writeNote(auto("c", "New note 2"));
      expect(writeNote(auto("c", "New note 2", "Work")).title).toBe("New note");
    });

    it("a name the user gives keeps the general rule, whatever it says", () => {
      writeNote(auto("a", "New note"));
      expect(writeNote(note("b", "New note")).title).toBe("New note-2");
    });

    const reopened = () =>
      Object.fromEntries(
        Object.values(readAllNotes(notesDir)).map((n) => [n.title, n.autoName ?? null]),
      );

    it("is still known as one after a restart, and an older file of that name is not", () => {
      fs.writeFileSync(path.join(notesDir, "New note.md"), "mine for years");
      writeNote(auto("a", "New note", null, "typed"));
      expect(reopened()).toEqual({ "New note": null, "New note 2": "New note 2" });
      expect(fs.readdirSync(notesDir).sort()).toEqual(["New note 2.md", "New note.md"]);
      expect(fs.readFileSync(path.join(notesDir, "New note 2.md"), "utf-8")).toBe("typed");
    });

    it("stops being one when the user types the same words, or renames the file elsewhere", () => {
      writeNote(auto("a", "New note"));
      writeNote(note("a", "New note"));
      writeNote(auto("b", "New note 2"));
      fs.renameSync(path.join(notesDir, "New note 2.md"), path.join(notesDir, "Plan.md"));
      expect(reopened()).toEqual({ "New note": null, Plan: null });
    });
  });
});

// ─── Electron hygiene (2026-09-07): folders survive, the vault is never made twice, paths stay inside ───

describe("IPC handlers — folders, a missing vault, and path containment", () => {
  let handlers;
  let shell;

  beforeEach(async () => {
    const electron = await import("electron");
    shell = electron.shell;
    const { registerNoteFileIPC } = await import("../../electron/noteFileManager.js");
    registerNoteFileIPC(
      () => null,
      () => notesDir,
      { claimWrite: () => {}, claimUnlink: () => {}, releaseUnlinkClaim: () => {} },
    );
    // The most recent registration wins; earlier ones closed over other vaults.
    handlers = Object.fromEntries(
      electron.ipcMain.handle.mock.calls.map(([channel, fn]) => [channel, fn]),
    );
    readAllNotes(notesDir);
  });

  const note = (id, title, folder = null) => ({
    id,
    title,
    folder,
    content: { title, blocks: [{ id: "b1", type: "p", text: "body" }] },
  });

  // Decision D8 (2026-09-07): a folder is a directory the user made; only an
  // explicit folder removal takes one away. Until this the write path removed
  // the emptied parent, so moving the last note out of a folder deleted it.
  it("moving the last note out of a folder keeps the folder", () => {
    handlers["write-note"](null, note("n1", "Plan", "Work"));
    expect(fs.existsSync(path.join(notesDir, "Work", "Plan.md"))).toBe(true);

    handlers["write-note"](null, note("n1", "Plan", null));

    expect(fs.existsSync(path.join(notesDir, "Plan.md"))).toBe(true);
    expect(fs.existsSync(path.join(notesDir, "Work", "Plan.md"))).toBe(false);
    expect(fs.statSync(path.join(notesDir, "Work")).isDirectory()).toBe(true);
  });

  it("refuses to write into a vault that is missing, and makes nothing", () => {
    fs.rmSync(notesDir, { recursive: true, force: true });

    expect(() => handlers["write-note"](null, note("n2", "New"))).toThrow(/missing/);
    expect(() => handlers["save-image"](null, { fileName: "a.png", dataBase64: "AA==" })).toThrow(
      /missing/,
    );
    expect(handlers["read-all-notes"]()).toEqual({});

    expect(fs.existsSync(notesDir)).toBe(false);
  });

  it("resolves attachments only inside the vault", async () => {
    const outside = path.join(path.dirname(notesDir), `${path.basename(notesDir)}-outside.png`);
    fs.writeFileSync(outside, "x");
    fs.mkdirSync(path.join(notesDir, "attachments"));
    fs.writeFileSync(path.join(notesDir, "attachments", "in.png"), "x");
    try {
      expect(handlers["resolve-attachment"](null, "in.png")).toBe(
        path.join(notesDir, "attachments", "in.png"),
      );
      expect(handlers["get-file-size"](null, "in.png")).toBe(1);
      const traversal = `../${path.basename(outside)}`;
      expect(handlers["resolve-attachment"](null, traversal)).toBeNull();
      expect(handlers["get-file-size"](null, traversal)).toBeNull();
      expect(await handlers["copy-image-to-clipboard"](null, `../${traversal}`)).toBe(false);
      expect(handlers["resolve-attachment"](null, outside)).toBeNull();
    } finally {
      fs.rmSync(outside, { force: true });
    }
  });

  // Every handler finds an attachment as the note draws it (the boojy-att
  // protocol), in Obsidian's order (`attachmentPath.ts`). Copy image looked
  // only in attachments/, and Show in Finder tried it first, so a picture
  // stored elsewhere drew but could not be copied, and a namesake in
  // attachments/ was revealed in its place.
  it("finds an attachment as the note draws it: the path as written, then by name", () => {
    fs.mkdirSync(path.join(notesDir, "Images"));
    fs.writeFileSync(path.join(notesDir, "Images", "photo.png"), "xx");
    fs.mkdirSync(path.join(notesDir, "attachments"));
    fs.writeFileSync(path.join(notesDir, "shot.png"), "root");
    fs.writeFileSync(path.join(notesDir, "attachments", "shot.png"), "x");
    fs.writeFileSync(path.join(notesDir, "attachments", "only.png"), "x");

    expect(handlers["resolve-attachment"](null, "Images/photo.png")).toBe(
      path.join(notesDir, "Images", "photo.png"),
    );
    expect(handlers["get-file-size"](null, "Images/photo.png")).toBe(2);
    expect(handlers["resolve-attachment"](null, "shot.png")).toBe(path.join(notesDir, "shot.png"));
    expect(handlers["get-file-size"](null, "shot.png")).toBe(4);
    expect(handlers["resolve-attachment"](null, "only.png")).toBe(
      path.join(notesDir, "attachments", "only.png"),
    );
    // A folder is no attachment.
    expect(handlers["resolve-attachment"](null, "Images")).toBeNull();
  });

  // 18 of 23 embeds in an Obsidian vault named a file in another folder
  // (`….assets/`), and only the root and attachments/ were tried.
  it("locates an embed's file from its note's folder, as Obsidian does", () => {
    fs.mkdirSync(path.join(notesDir, "Uni", "Mock.assets"), { recursive: true });
    fs.writeFileSync(path.join(notesDir, "Uni", "Mock.assets", "q08.png"), "x");
    fs.writeFileSync(path.join(notesDir, "Uni", "beside.png"), "x");

    expect(handlers["locate-attachment"](null, "q08.png", "Uni")).toBe("Uni/Mock.assets/q08.png");
    expect(handlers["locate-attachment"](null, "beside.png", "Uni")).toBe("Uni/beside.png");
    expect(handlers["locate-attachment"](null, "Mock.assets/q08.png#x", null)).toBe(
      "Uni/Mock.assets/q08.png",
    );
    expect(handlers["locate-attachment"](null, "nowhere.png", "Uni")).toBeNull();
    // Each action is then handed the path found, and reaches that file.
    expect(handlers["resolve-attachment"](null, "Uni/Mock.assets/q08.png")).toBe(
      path.join(notesDir, "Uni", "Mock.assets", "q08.png"),
    );
  });

  // `![](diagram%23one.svg)` finds `diagram#one.svg`; the path found is then
  // taken as it is, never read again as an address with a `#one.svg` subpath.
  it("reaches a found file whose name holds a #", () => {
    fs.mkdirSync(path.join(notesDir, "Figs"));
    fs.writeFileSync(path.join(notesDir, "Figs", "diagram#one.svg"), "x");

    const rel = handlers["locate-attachment"](null, "diagram%23one.svg", null, true);
    expect(rel).toBe("Figs/diagram#one.svg");
    expect(handlers["resolve-attachment"](null, rel)).toBe(
      path.join(notesDir, "Figs", "diagram#one.svg"),
    );
  });

  // Find it… copies the picked file in under the name the lookup reads:
  // `my%20picture.svg` was copied as itself and the card stayed Not found.
  it("copies a found file in under the name the embed is looked up by", async () => {
    const { dialog } = await import("electron");
    const picked = path.join(os.tmpdir(), `boojy-pick-${Date.now()}.svg`);
    fs.writeFileSync(picked, "x");
    dialog.showOpenDialog = vi.fn(async () => ({ canceled: false, filePaths: [picked] }));
    try {
      expect(await handlers["find-attachment"](null, "my%20picture.svg", true)).toBe(true);
      expect(await handlers["find-attachment"](null, "Slides.pdf#page=2")).toBe(true);
    } finally {
      fs.rmSync(picked);
    }

    expect(handlers["locate-attachment"](null, "my%20picture.svg", "Notes", true)).toBe(
      "attachments/my picture.svg",
    );
    expect(handlers["locate-attachment"](null, "Slides.pdf#page=2", null)).toBe(
      "attachments/Slides.pdf",
    );
  });

  // Found by name, shortest path first: a paste named as an older file
  // elsewhere would be shadowed by it, so it takes a name no file has.
  it("names a pasted file apart from every file in the vault", () => {
    fs.mkdirSync(path.join(notesDir, "Old"));
    fs.writeFileSync(path.join(notesDir, "Old", "photo.png"), "old");

    const saved = handlers["save-attachment"](null, { fileName: "photo.png", dataBase64: "AA==" });

    expect(saved.filename).toBe("photo-2.png");
    expect(handlers["locate-attachment"](null, "photo-2.png", null)).toBe(
      "attachments/photo-2.png",
    );
    expect(handlers["locate-attachment"](null, "photo.png", null)).toBe("Old/photo.png");
    // The next paste of the same name sees the one just written.
    expect(handlers["save-image"](null, { fileName: "photo.png", dataBase64: "AA==" })).toBe(
      "photo-3.png",
    );
  });

  // The sidebar's list stops at 5,000 files; finding a picture must not.
  // Making the files is the slow part (9 s on Windows CI), not the lookup.
  it("finds a file by name in a vault of more than 5,000 files", () => {
    const dir = path.join(notesDir, "Scans");
    fs.mkdirSync(dir);
    for (let i = 0; i < 5001; i++) fs.writeFileSync(path.join(dir, `scan-${i}.png`), "");

    expect(handlers["locate-attachment"](null, "scan-5000.png", null)).toBe("Scans/scan-5000.png");
  }, 30_000);

  it("opens and reveals only paths inside the vault, the vault root included", async () => {
    shell.openPath = vi.fn(async () => "");
    shell.showItemInFolder = vi.fn();
    const inside = path.join(notesDir, "Note.md");
    fs.writeFileSync(inside, "x");
    const outside = path.dirname(notesDir); // exists, and is not the vault

    await handlers["open-path"](null, inside);
    handlers["show-item-in-folder"](null, notesDir);
    await handlers["open-path"](null, outside);
    handlers["show-item-in-folder"](null, outside);
    await handlers["open-path"](null, path.join(notesDir, "..", path.basename(outside)));

    expect(shell.openPath.mock.calls).toEqual([[inside]]);
    expect(shell.showItemInFolder.mock.calls).toEqual([[notesDir]]);
  });
});

// A rename or move made outside the app leaves the indexed path empty. Read
// as a delete, the renderer kept the note because edits were pending and the
// next write recreated the old path beside the renamed file (review
// 2026-09-07, §2.9). The disk's own identity for a file is its inode; it is
// recorded for every note read or written this session and consulted when an
// indexed path is reported gone. Identity that cannot be established (a copy
// and delete, a real delete) stays the delete it looks like.
describe("relocateNote — an outside rename or move is the same note", () => {
  let relocateNote;
  let getIdIndex;
  let writeNote;

  beforeEach(async () => {
    const electron = await import("electron");
    const mod = await import("../../electron/noteFileManager.js");
    relocateNote = mod.relocateNote;
    getIdIndex = mod.getIdIndex;
    mod.registerNoteFileIPC(
      () => null,
      () => notesDir,
      { claimWrite: () => {}, claimUnlink: () => {}, releaseUnlinkClaim: () => {} },
    );
    const handler = electron.ipcMain.handle.mock.calls.findLast(([c]) => c === "write-note")[1];
    writeNote = (note) => handler(null, note);
    const taken = electron.ipcMain.handle.mock.calls.findLast(
      ([c]) => c === "outside-move-taken",
    )[1];
    moveTaken = (id) => taken(null, id);
  });
  let moveTaken;

  const idOf = (rel) => Object.entries(getIdIndex()).find(([, p]) => p === rel)?.[0];

  it("follows a rename in the same folder: the index re-points, the note keeps its id and gets the new title", () => {
    fs.writeFileSync(path.join(notesDir, "Alpha.md"), "Alpha body.\n");
    readAllNotes(notesDir);
    const id = idOf("Alpha.md");
    fs.renameSync(path.join(notesDir, "Alpha.md"), path.join(notesDir, "Renamed.md"));

    const moved = relocateNote(path.join(notesDir, "Alpha.md"), notesDir);

    expect(moved?.note.id).toBe(id);
    expect(moved.note.title).toBe("Renamed");
    expect(moved.note.folder).toBeNull();
    expect(moved.sameBytes).toBe(true);
    expect(moved.displaced).toBeNull();
    expect(getIdIndex()).toEqual({ [id]: "Renamed.md" });
    // Persisted, so a restart reads the moved file under the same id.
    expect(JSON.parse(fs.readFileSync(indexPath(notesDir), "utf-8"))).toEqual({
      [id]: "Renamed.md",
    });
  });

  it("follows a move into another folder, and a whole folder moved with the note in it", () => {
    fs.mkdirSync(path.join(notesDir, "Old"));
    fs.writeFileSync(path.join(notesDir, "Old", "Alpha.md"), "Alpha body.\n");
    readAllNotes(notesDir);
    const id = idOf(path.join("Old", "Alpha.md"));

    fs.renameSync(path.join(notesDir, "Old"), path.join(notesDir, "New"));
    const moved = relocateNote(path.join(notesDir, "Old", "Alpha.md"), notesDir);
    expect(moved?.note.id).toBe(id);
    expect(moved.note.folder).toBe("New");
    expect(getIdIndex()[id]).toBe(path.join("New", "Alpha.md"));

    fs.mkdirSync(path.join(notesDir, "Archive"));
    fs.renameSync(
      path.join(notesDir, "New", "Alpha.md"),
      path.join(notesDir, "Archive", "Alpha.md"),
    );
    const again = relocateNote(path.join(notesDir, "New", "Alpha.md"), notesDir);
    expect(again?.note.id).toBe(id);
    expect(again.note.folder).toBe("Archive");
    expect(getIdIndex()[id]).toBe(path.join("Archive", "Alpha.md"));
  });

  it("knows the file the app itself wrote last: a rename after the app's own save is followed, and the next write lands at the new path", () => {
    readAllNotes(notesDir);
    const note = {
      id: "n1",
      title: "Alpha",
      folder: null,
      content: { title: "Alpha", blocks: [{ id: "b", type: "p", text: "Alpha body. one" }] },
    };
    writeNote(note);
    fs.renameSync(path.join(notesDir, "Alpha.md"), path.join(notesDir, "Renamed.md"));

    const moved = relocateNote(path.join(notesDir, "Alpha.md"), notesDir);
    expect(moved?.note.id).toBe("n1");
    expect(moved.sameBytes).toBe(true);

    // The pending text goes out under the name the disk holds; nothing is
    // made at the old path.
    const written = writeNote({
      ...note,
      title: "Renamed",
      content: { title: "Renamed", blocks: [{ id: "b", type: "p", text: "Alpha body. one two" }] },
    });
    expect(written.title).toBe("Renamed");
    expect(fs.existsSync(path.join(notesDir, "Alpha.md"))).toBe(false);
    expect(fs.readFileSync(path.join(notesDir, "Renamed.md"), "utf-8")).toBe("Alpha body. one two");
  });

  it("says when the moved file also changed, so the add it produces is delivered as the change it is", () => {
    fs.writeFileSync(path.join(notesDir, "Alpha.md"), "Alpha body.\n");
    readAllNotes(notesDir);
    fs.renameSync(path.join(notesDir, "Alpha.md"), path.join(notesDir, "Renamed.md"));
    fs.writeFileSync(path.join(notesDir, "Renamed.md"), "Alpha body.\nEdited outside.\n");

    const moved = relocateNote(path.join(notesDir, "Alpha.md"), notesDir);
    expect(moved?.note.title).toBe("Renamed");
    expect(moved.sameBytes).toBe(false);
  });

  it("is a delete when nothing in the vault holds the inode: a real delete, or a copy and delete", () => {
    fs.writeFileSync(path.join(notesDir, "Alpha.md"), "Alpha body.\n");
    fs.writeFileSync(path.join(notesDir, "Beta.md"), "Beta body.\n");
    readAllNotes(notesDir);
    const id = idOf("Alpha.md");

    fs.copyFileSync(path.join(notesDir, "Alpha.md"), path.join(notesDir, "Copied.md"));
    fs.unlinkSync(path.join(notesDir, "Alpha.md"));

    expect(relocateNote(path.join(notesDir, "Alpha.md"), notesDir)).toBeNull();
    expect(getIdIndex()[id]).toBe("Alpha.md"); // the caller's rebuild cleans it
  });

  it("is nothing for a path that is not an indexed note's, or a file that is still there", () => {
    fs.writeFileSync(path.join(notesDir, "Alpha.md"), "Alpha body.\n");
    readAllNotes(notesDir);
    expect(relocateNote(path.join(notesDir, "Alpha.md"), notesDir)).toBeNull();
    expect(relocateNote(path.join(notesDir, "Never.md"), notesDir)).toBeNull();
  });

  it("gives the file to the note whose inode it holds when it was moved over another note (`mv -f`), and reports the other displaced", () => {
    fs.writeFileSync(path.join(notesDir, "Alpha.md"), "Alpha body.\n");
    fs.writeFileSync(path.join(notesDir, "Beta.md"), "Beta body.\n");
    readAllNotes(notesDir);
    const alpha = idOf("Alpha.md");
    const beta = idOf("Beta.md");
    fs.renameSync(path.join(notesDir, "Alpha.md"), path.join(notesDir, "Beta.md"));

    const moved = relocateNote(path.join(notesDir, "Alpha.md"), notesDir);
    expect(moved?.note.id).toBe(alpha);
    expect(moved.note.title).toBe("Beta");
    expect(moved.displaced).toBe(beta);
    expect(getIdIndex()).toEqual({ [alpha]: "Beta.md" });
  });

  // A save the window sent before it took up an outside move: the race the
  // Windows runner found (#432), seen in the main process alone.
  const save = (id, title, text) =>
    writeNote({
      id,
      title,
      folder: null,
      content: { title, blocks: [{ id: "b1", type: "p", text }] },
    });

  it("writes a save carrying the name from before an outside move under the new name, never moving the file back", () => {
    fs.writeFileSync(path.join(notesDir, "Alpha.md"), "Alpha body.\n");
    readAllNotes(notesDir);
    const id = idOf("Alpha.md");
    fs.renameSync(path.join(notesDir, "Alpha.md"), path.join(notesDir, "Alpha 4.md"));
    relocateNote(path.join(notesDir, "Alpha.md"), notesDir); // the watcher

    const written = save(id, "Alpha", "Alpha body. typed");
    expect(written.title).toBe("Alpha 4");
    expect(fs.readdirSync(notesDir).filter((f) => f.endsWith(".md"))).toEqual(["Alpha 4.md"]);
    expect(fs.readFileSync(path.join(notesDir, "Alpha 4.md"), "utf-8")).toBe("Alpha body. typed");
  });

  it("follows the file when the save comes before the watcher has seen the move", () => {
    fs.writeFileSync(path.join(notesDir, "Alpha.md"), "Alpha body.\n");
    readAllNotes(notesDir);
    const id = idOf("Alpha.md");
    fs.renameSync(path.join(notesDir, "Alpha.md"), path.join(notesDir, "Alpha 4.md"));

    const written = save(id, "Alpha", "Alpha body. typed");
    expect(written.title).toBe("Alpha 4");
    expect(fs.readdirSync(notesDir).filter((f) => f.endsWith(".md"))).toEqual(["Alpha 4.md"]);
    expect(getIdIndex()).toEqual({ [id]: "Alpha 4.md" });
  });

  it("refuses a save over a file moved and changed outside, by the watcher's way or the save's", () => {
    for (const watcherFirst of [true, false]) {
      fs.rmSync(notesDir, { recursive: true, force: true });
      fs.mkdirSync(notesDir);
      fs.writeFileSync(path.join(notesDir, "Alpha.md"), "Alpha body.\n");
      readAllNotes(notesDir);
      const id = idOf("Alpha.md");
      fs.renameSync(path.join(notesDir, "Alpha.md"), path.join(notesDir, "Alpha 4.md"));
      fs.writeFileSync(path.join(notesDir, "Alpha 4.md"), "Theirs, edited.\n");
      if (watcherFirst) relocateNote(path.join(notesDir, "Alpha.md"), notesDir);

      const written = save(id, "Alpha", "Alpha body. mine");
      expect(written.stale).toBe(true);
      expect(written.note.title).toBe("Alpha 4");
      expect(fs.readFileSync(path.join(notesDir, "Alpha 4.md"), "utf-8")).toBe("Theirs, edited.\n");
      expect(fs.readdirSync(notesDir).filter((f) => f.endsWith(".md"))).toEqual(["Alpha 4.md"]);
    }
  });

  it("knows every name from before a run of outside moves", () => {
    fs.writeFileSync(path.join(notesDir, "A.md"), "Body.\n");
    readAllNotes(notesDir);
    const id = idOf("A.md");
    fs.renameSync(path.join(notesDir, "A.md"), path.join(notesDir, "B.md"));
    relocateNote(path.join(notesDir, "A.md"), notesDir);
    fs.renameSync(path.join(notesDir, "B.md"), path.join(notesDir, "C.md"));
    relocateNote(path.join(notesDir, "B.md"), notesDir);

    expect(save(id, "B", "Body. typed").title).toBe("C");
    expect(fs.readdirSync(notesDir).filter((f) => f.endsWith(".md"))).toEqual(["C.md"]);
  });

  it("renames back as asked once the window has taken up the new name, with no save between", () => {
    fs.writeFileSync(path.join(notesDir, "Alpha.md"), "Alpha body.\n");
    readAllNotes(notesDir);
    const id = idOf("Alpha.md");
    fs.renameSync(path.join(notesDir, "Alpha.md"), path.join(notesDir, "Alpha 4.md"));
    relocateNote(path.join(notesDir, "Alpha.md"), notesDir);
    moveTaken(id);

    expect(save(id, "Alpha", "Alpha body. typed").title).toBe("Alpha");
    expect(fs.readdirSync(notesDir).filter((f) => f.endsWith(".md"))).toEqual(["Alpha.md"]);
  });

  // Windows CI, 2026-10-31: a note deleted outside was taken for moved onto the
  // note being typed in, whose file then held the deleted note's text. A file id
  // there is 64 bits; the plain stat's Number rounds it, so two files made
  // together can share one. Identity is read exact (`fileIdentity`, bigint).
  it("never takes a deleted note for moved onto another whose file id only rounds alike", () => {
    fs.writeFileSync(path.join(notesDir, "Essay.md"), "First.\n");
    fs.writeFileSync(path.join(notesDir, "Other.md"), "Other.\n");
    const realStat = fs.statSync;
    // What Windows' plain stat gives: two exact ids, one rounded Number.
    const spy = vi.spyOn(fs, "statSync").mockImplementation((p, opts) => {
      const st = realStat(p, opts);
      if (!opts?.bigint && String(p).endsWith(".md")) st.ino = 2 ** 60;
      return st;
    });
    try {
      readAllNotes(notesDir);
      const essay = idOf("Essay.md");
      fs.unlinkSync(path.join(notesDir, "Other.md"));

      expect(relocateNote(path.join(notesDir, "Other.md"), notesDir)).toBeNull();
      expect(getIdIndex()[essay]).toBe("Essay.md");
      expect(fs.readFileSync(path.join(notesDir, "Essay.md"), "utf-8")).toBe("First.\n");
    } finally {
      spy.mockRestore();
    }
  });

  // Two names for one file (a hard link) are two notes holding one identity:
  // one name deleted is a delete, never the note moving onto the other name.
  it("never takes a deleted note for moved onto another note holding the same file", () => {
    fs.writeFileSync(path.join(notesDir, "Essay.md"), "First.\n");
    fs.linkSync(path.join(notesDir, "Essay.md"), path.join(notesDir, "Other.md"));
    readAllNotes(notesDir);
    const essay = idOf("Essay.md");
    fs.unlinkSync(path.join(notesDir, "Other.md"));

    expect(relocateNote(path.join(notesDir, "Other.md"), notesDir)).toBeNull();
    expect(getIdIndex()[essay]).toBe("Essay.md");
  });

  it("forgets a note's identity once the vault walk finds its file gone, so a reused inode is never taken for it", () => {
    fs.writeFileSync(path.join(notesDir, "Alpha.md"), "Alpha body.\n");
    readAllNotes(notesDir);
    fs.unlinkSync(path.join(notesDir, "Alpha.md"));
    readAllNotes(notesDir); // the rebuild after a delete: the stale entry goes
    fs.writeFileSync(path.join(notesDir, "Later.md"), "Alpha body.\n");
    expect(relocateNote(path.join(notesDir, "Alpha.md"), notesDir)).toBeNull();
  });
});

describe("saveIndex", () => {
  // Called from file events and every note operation: a failed save (another
  // copy of the app renaming the same temp file away, a full disk) must never
  // become an uncaught exception in the main process.
  afterEach(() => vi.restoreAllMocks());
  const blockedDir = () => {
    const file = path.join(indexDir, "not-a-directory");
    fs.writeFileSync(file, "");
    return path.join(file, "note-indexes");
  };

  it("never throws, and the next save writes what it could not", () => {
    loadIndex(notesDir);
    getIdIndex()["note-1"] = "A.md";
    setIndexDir(blockedDir());
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(saveIndex(notesDir)).toBe(false);

    setIndexDir(indexDir);
    expect(saveIndex(notesDir)).toBe(true);
    expect(JSON.parse(fs.readFileSync(indexPath(notesDir), "utf-8"))).toEqual({ "note-1": "A.md" });
  });
});

describe("readAllNotes — a save the app died in", () => {
  it("lists a leftover temp file that may hold the last save as a recovered note", () => {
    const tmp = path.join(notesDir, ".~Plan.md.tmp");
    fs.writeFileSync(tmp, "the last save\n");
    const hourAgo = new Date(Date.now() - 3_600_000);
    fs.utimesSync(tmp, hourAgo, hourAgo);

    const titles = Object.values(readAllNotes(notesDir)).map((n) => n.title);

    expect(titles).toHaveLength(1);
    expect(titles[0]).toMatch(/^Plan \(recovered \d{4}-\d{2}-\d{2}\)$/);
    expect(fs.existsSync(tmp)).toBe(false);
  });
});
