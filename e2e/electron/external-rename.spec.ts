/**
 * A note renamed or moved outside the app is still the same note, pending
 * edits included.
 *
 * Reproduces the review finding (2026-09-07, §2.9): the watcher reported an
 * outside rename as an unlink of the old path, the renderer rebuilt from disk
 * and kept the note because edits to it were pending, the flush found no
 * index entry for it and `write-note` made a fresh file under the old name,
 * or a whole directory under the old folder, beside the renamed one. Two
 * files, two rows, and the user's edits in the one they had just moved away
 * from.
 *
 * Rule (2026-09-08): the disk's own identity for a file is its inode; the
 * main process records it for every note it reads or writes, and an unlink
 * of an indexed path whose inode is found elsewhere in the vault is a move,
 * not a delete. The note's index entry follows, the renderer adopts the new
 * name and folder as a change of record (no history entry, the same path as
 * the filename a write produced), and the next flush writes the pending text
 * at the new path. Needs the real app: the watcher, the index and the write
 * debounce are the whole story.
 */
import fs from "node:fs";
import { expect, test } from "@playwright/test";
import {
  END_OF_LINE,
  SETTLE_MS,
  editorTitle,
  expandAllFolders,
  expectTitlesMatchFiles,
  launchApp,
  noteText,
  sidebarNoteTitles,
  sleep,
  waitForFile,
  mdFiles,
  renameRow,
  typeAtEnd,
  copyTitle,
} from "./harness";

test("a note renamed outside while edits are pending follows the new name", async () => {
  const h = await launchApp({ "Alpha.md": "Alpha body.\n" });
  try {
    await h.openNote("Alpha");
    await typeAtEnd(h.page, " one");
    await waitForFile(h.vault.file("Alpha.md"), (t) => t === "Alpha body. one\n");
    await sleep(SETTLE_MS);

    // Inside the write debounce of the next keystroke, the file is renamed in
    // Finder. Before: the unlink rebuilt state from disk, the kept note had no
    // index entry, and the flush recreated Alpha.md beside Renamed.md.
    await typeAtEnd(h.page, " two");
    fs.renameSync(h.vault.file("Alpha.md"), h.vault.file("Renamed.md"));

    await waitForFile(h.vault.file("Renamed.md"), (t) => t === "Alpha body. one two\n", {
      label: "the pending edit at the new name",
    });
    await sleep(SETTLE_MS);
    expect(mdFiles(h.vault)).toEqual(["Renamed.md"]);
    expect(await sidebarNoteTitles(h.page)).toEqual(["Renamed"]);
    expect(await editorTitle(h.page)).toBe("Renamed");
    expect(await noteText(h.page)).toBe("Alpha body. one two");

    // The note is still the note: typing on reaches the renamed file.
    await typeAtEnd(h.page, " three");
    await waitForFile(h.vault.file("Renamed.md"), (t) => t === "Alpha body. one two three\n");
    await sleep(SETTLE_MS);
    expect(mdFiles(h.vault)).toEqual(["Renamed.md"]);
    expect(h.pageErrors).toEqual([]);
  } finally {
    await h.close();
  }
});

test("a note renamed outside before its first save of the session follows the new name, with no conflict copy", async () => {
  const h = await launchApp({ "Alpha.md": "Alpha body.\n" });
  try {
    await h.openNote("Alpha");
    // The app has read this file and never written it: the only bytes it
    // knows are the ones it loaded. The rename lands with the first edit
    // still inside the write debounce.
    await typeAtEnd(h.page, " one");
    fs.renameSync(h.vault.file("Alpha.md"), h.vault.file("Renamed.md"));

    await waitForFile(h.vault.file("Renamed.md"), (t) => t === "Alpha body. one\n", {
      label: "the pending edit at the new name",
    });
    await sleep(SETTLE_MS);
    expect(mdFiles(h.vault)).toEqual(["Renamed.md"]);
    expect(await sidebarNoteTitles(h.page)).toEqual(["Renamed"]);
    expect(await editorTitle(h.page)).toBe("Renamed");
    expect(h.pageErrors).toEqual([]);
  } finally {
    await h.close();
  }
});

test("a folder moved outside while a note in it has pending edits does not bring the old folder back", async () => {
  const h = await launchApp({ "Old/Alpha.md": "Alpha body.\n", "Beta.md": "Beta body.\n" });
  try {
    await expandAllFolders(h.page);
    await h.openNote("Alpha");
    await typeAtEnd(h.page, " one");
    await waitForFile(h.vault.file("Old/Alpha.md"), (t) => t === "Alpha body. one\n");
    await sleep(SETTLE_MS);

    // `mv Old New` in the shell. Before: `Old/Alpha.md` came back, directory
    // and all, holding the pending edit, while `New/Alpha.md` kept the old text.
    await typeAtEnd(h.page, " two");
    fs.renameSync(h.vault.file("Old"), h.vault.file("New"));

    await waitForFile(h.vault.file("New/Alpha.md"), (t) => t === "Alpha body. one two\n", {
      label: "the pending edit under the moved folder",
    });
    await sleep(SETTLE_MS);
    expect(h.vault.exists("Old")).toBe(false);
    expect(mdFiles(h.vault)).toEqual(["Beta.md", "New/Alpha.md"]);
    await expectTitlesMatchFiles(h.page, h.vault);
    expect(await h.page.locator('[data-folder-path="New"]').count()).toBe(1);
    expect(await h.page.locator('[data-folder-path="Old"]').count()).toBe(0);
    expect(await editorTitle(h.page)).toBe("Alpha");
    expect(await noteText(h.page)).toBe("Alpha body. one two");
    expect(h.pageErrors).toEqual([]);
  } finally {
    await h.close();
  }
});

test("a note renamed outside with nothing pending keeps its place in the editor", async () => {
  const h = await launchApp({ "Alpha.md": "Alpha body.\n", "Beta.md": "Beta body.\n" });
  try {
    await h.openNote("Alpha");
    const before = h.vault.mtimeMs("Alpha.md");
    fs.renameSync(h.vault.file("Alpha.md"), h.vault.file("Renamed.md"));

    // The open note takes its new name; nothing is rewritten for a rename
    // the app did not make, so the file's mtime is untouched.
    await expect.poll(() => editorTitle(h.page), { timeout: 5_000 }).toBe("Renamed");
    await sleep(SETTLE_MS);
    expect(mdFiles(h.vault)).toEqual(["Beta.md", "Renamed.md"]);
    expect((await sidebarNoteTitles(h.page)).sort()).toEqual(["Beta", "Renamed"]);
    expect(await noteText(h.page)).toBe("Alpha body.");
    expect(h.vault.mtimeMs("Renamed.md")).toBe(before);

    await typeAtEnd(h.page, " more");
    await waitForFile(h.vault.file("Renamed.md"), (t) => t === "Alpha body. more\n");
    await sleep(SETTLE_MS);
    expect(mdFiles(h.vault)).toEqual(["Beta.md", "Renamed.md"]);
    expect(h.pageErrors).toEqual([]);
  } finally {
    await h.close();
  }
});

for (const place of ["[data-title]", '[data-note-name="path"]']) {
  test(`a note renamed outside with the caret in its name (${place}) shows the new one, and typing goes on from it`, async () => {
    const h = await launchApp({ "Alpha.md": "Start.\n" });
    try {
      await h.openNote("Alpha");
      const name = h.page.locator(place);
      await name.click();
      await h.page.keyboard.press(END_OF_LINE);
      // Typed in and saved: the field has been the user's, and is at rest.
      await h.page.keyboard.type(" one");
      await expect.poll(() => mdFiles(h.vault)).toEqual(["Alpha one.md"]);
      await sleep(SETTLE_MS);
      fs.renameSync(h.vault.file("Alpha one.md"), h.vault.file("Beta.md"));
      await expect(name).toHaveText("Beta", { timeout: 10_000 });
      await h.page.keyboard.press(END_OF_LINE);
      await h.page.keyboard.type(" two");
      await expect.poll(() => mdFiles(h.vault)).toEqual(["Beta two.md"]);
      expect(h.vault.read("Beta two.md")).toBe("Start.\n");
      expect(h.pageErrors).toEqual([]);
    } finally {
      await h.close();
    }
  });
}

test("a save that lands before the watcher has seen an outside rename follows the file, never recreating the old name", async () => {
  // Found on the Windows runner (#432's traces): the save reached the old path
  // before the watcher reported the rename (it waits for files to settle), so
  // it made the file there again; the watcher then saw no move, the renamed
  // file read as a new note, and typing went on into the old name.
  const h = await launchApp({ "Alpha.md": "Start." });
  try {
    await h.openNote("Alpha");
    await typeAtEnd(h.page, " w0");
    await sleep(SETTLE_MS);
    let name = "Alpha";
    for (let i = 1; i <= 4; i++) {
      await h.page.keyboard.type(` w${i}`);
      // The text commit (300 ms) and the save's debounce (500 ms) are running:
      // the rename lands just before the save, inside the watcher's settling.
      await sleep(700);
      const next = `Alpha ${i}`;
      fs.renameSync(h.vault.file(`${name}.md`), h.vault.file(`${next}.md`));
      name = next;
    }
    await sleep(SETTLE_MS * 2);
    expect(mdFiles(h.vault)).toEqual([`${name}.md`]);
    expect(h.vault.read(`${name}.md`)).toBe("Start. w0 w1 w2 w3 w4");
    expect(await editorTitle(h.page)).toBe(name);
    expect(await sidebarNoteTitles(h.page)).toEqual([name]);
    expect(h.pageErrors).toEqual([]);
  } finally {
    await h.close();
  }
});

test("a rename the moment a save has landed is followed: one file, all the typing in it", async () => {
  // Found with #578's fix in place: it looks for a change up to the instant
  // the new file is swapped in. One right after left the app not knowing which
  // file it had written, and the typing went into a second one.
  const h = await launchApp({ "Alpha.md": "Start.\n" });
  try {
    await h.openNote("Alpha");
    await h.app.evaluate(
      (_, { from, to }) => {
        const fs = process.getBuiltinModule("node:fs");
        const rename = fs.renameSync;
        fs.renameSync = (a, b) => {
          rename(a, b);
          if (String(b) !== from) return;
          fs.renameSync = rename;
          rename(from, to);
        };
      },
      { from: h.vault.file("Alpha.md"), to: h.vault.file("Moved.md") },
    );
    await typeAtEnd(h.page, " mine");
    await expect.poll(() => mdFiles(h.vault), { intervals: [10] }).toEqual(["Moved.md"]);
    await h.page.keyboard.type(" again");
    await sleep(SETTLE_MS * 2);
    expect(mdFiles(h.vault)).toEqual(["Moved.md"]);
    expect(h.vault.read("Moved.md")).toBe("Start. mine again\n");
    expect(await editorTitle(h.page)).toBe("Moved");
    expect(await sidebarNoteTitles(h.page)).toEqual(["Moved"]);
    expect(h.pageErrors).toEqual([]);
  } finally {
    await h.close();
  }
});

test("a note renamed outside, then renamed back in the app, takes the name asked for", async () => {
  const h = await launchApp({ "Alpha.md": "Alpha body.\n" });
  try {
    await h.openNote("Alpha");
    await sleep(SETTLE_MS);
    fs.renameSync(h.vault.file("Alpha.md"), h.vault.file("Renamed.md"));
    await expect.poll(() => editorTitle(h.page), { timeout: 5_000 }).toBe("Renamed");
    await renameRow(h.page, "Renamed", "Alpha");
    await expect.poll(() => mdFiles(h.vault), { timeout: 5_000 }).toEqual(["Alpha.md"]);
    await sleep(SETTLE_MS);
    expect(h.vault.read("Alpha.md")).toBe("Alpha body.\n");
    expect(await editorTitle(h.page)).toBe("Alpha");
  } finally {
    await h.close();
  }
});

test("a note renamed and edited outside just before a save keeps the outside text, and the local one as a copy", async () => {
  const h = await launchApp({ "Alpha.md": "Start." });
  try {
    await h.openNote("Alpha");
    await typeAtEnd(h.page, " w0");
    await sleep(SETTLE_MS);
    await h.page.keyboard.type(" mine");
    // Inside the save's debounce, and the watcher's settling.
    await sleep(700);
    fs.renameSync(h.vault.file("Alpha.md"), h.vault.file("Moved.md"));
    fs.writeFileSync(h.vault.file("Moved.md"), "Theirs, edited.");
    await sleep(SETTLE_MS * 2);
    expect(h.vault.read("Moved.md")).toBe("Theirs, edited.");
    const copy = `${copyTitle("Moved")}.md`;
    expect(mdFiles(h.vault).sort()).toEqual([copy, "Moved.md"].sort());
    expect(h.vault.read(copy)).toBe("Start. w0 mine");
  } finally {
    await h.close();
  }
});

// Taking in the rename counted as an edit, so the next blur rewrote the file
// (a new inode, the sync client's "new file") and the next outside edit to it
// met "pending edits" and made a conflicted copy nobody caused.
test("a note renamed outside is not written back on blur, and its next outside edit is taken as is", async () => {
  const h = await launchApp({ "Alpha.md": "Alpha body.\n", "Beta.md": "Beta body.\n" });
  try {
    await h.openNote("Beta");
    fs.renameSync(h.vault.file("Alpha.md"), h.vault.file("Renamed.md"));
    await expect.poll(() => sidebarNoteTitles(h.page)).toContain("Renamed");
    await sleep(SETTLE_MS);
    const before = fs.statSync(h.vault.file("Renamed.md"), { bigint: true });

    await h.page.evaluate(() => window.dispatchEvent(new Event("blur")));
    await sleep(SETTLE_MS);
    const after = fs.statSync(h.vault.file("Renamed.md"), { bigint: true });
    expect(after.ino, "the file was rewritten").toBe(before.ino);
    expect(after.mtimeNs).toBe(before.mtimeNs);

    fs.writeFileSync(h.vault.file("Renamed.md"), "Alpha body.\nTheirs.\n");
    await sleep(SETTLE_MS * 2);
    expect(mdFiles(h.vault).sort()).toEqual(["Beta.md", "Renamed.md"]);
    expect(h.vault.read("Renamed.md")).toBe("Alpha body.\nTheirs.\n");
  } finally {
    await h.close();
  }
});
