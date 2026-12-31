/**
 * An outside edit the main process has read, but the window has not yet taken,
 * is still an edit nobody has seen: a save must not go over it. Only the
 * window says which version it holds (`versionsTaken`); a read says nothing.
 *
 * The outside edits are made at exact moments from inside the main process, in
 * the gaps where one was once lost: the re-read of the whole vault after an
 * outside delete (A), a save on its way while the watcher reads (B), and the
 * save's own temp file being written (C).
 */
import {
  type AppHandle,
  SETTLE_MS,
  editorText,
  holdSaves,
  launchApp,
  mdFiles,
  sleep,
  typeAtEnd,
  copyTitle,
} from "./harness";
import fs from "node:fs";
import { expect, test } from "@playwright/test";

const THEIRS = "Start.\n\nTheirs, from Dropbox.\n";
const copyOf = (name: string) => `${copyTitle(name)}.md`;

/**
 * The next whole-vault read waits for `edit()`, then finds `text` in `file`:
 * what is typed once it has `begun` is typed before the outside edit, and a
 * save that falls due meanwhile waits for that edit, whatever the machine's speed.
 */
async function editDuringReread(h: AppHandle, file: string, text: string) {
  await h.app.evaluate(
    ({ ipcMain }, { file, text }) => {
      type Handler = (...args: unknown[]) => unknown;
      const handlers = (ipcMain as unknown as { _invokeHandlers: Map<string, Handler> })
        ._invokeHandlers;
      const read = handlers.get("read-all-notes")!;
      const write = handlers.get("write-note")!;
      const begun = Promise.withResolvers<void>();
      const typed = Promise.withResolvers<void>();
      const edited = Promise.withResolvers<void>();
      const edit = () => {
        typed.resolve();
        return edited.promise;
      };
      Object.assign(globalThis, { reread: { begun: begun.promise, edit } });
      handlers.set("read-all-notes", async (...args) => {
        handlers.set("read-all-notes", read);
        begun.resolve();
        await typed.promise;
        process.getBuiltinModule("node:fs").writeFileSync(file, text);
        const notes = await read(...args);
        handlers.set("write-note", write);
        edited.resolve();
        return notes;
      });
      handlers.set("write-note", async (...args) => {
        await edited.promise;
        return write(...args);
      });
    },
    { file, text },
  );
  type Reread = { reread: { begun: Promise<void>; edit: () => Promise<void> } };
  return {
    begun: () => h.app.evaluate(() => (globalThis as unknown as Reread).reread.begun),
    edit: () => h.app.evaluate(() => (globalThis as unknown as Reread).reread.edit()),
  };
}

/**
 * The next whole-vault read waits for the app's next save to arrive, finds `text`
 * in `file`, and answers once that save is done: the save falls inside the
 * re-read whatever the machine's speed. `begun` is the read being asked for.
 */
async function editAsTheSaveArrives(h: AppHandle, file: string, text: string) {
  await h.app.evaluate(
    ({ ipcMain }, { file, text }) => {
      type Handler = (...args: unknown[]) => unknown;
      const handlers = (ipcMain as unknown as { _invokeHandlers: Map<string, Handler> })
        ._invokeHandlers;
      const read = handlers.get("read-all-notes")!;
      const write = handlers.get("write-note")!;
      const arrived = Promise.withResolvers<void>();
      const edited = Promise.withResolvers<void>();
      const saved = Promise.withResolvers<void>();
      const begun = Promise.withResolvers<void>();
      (globalThis as unknown as { begun: Promise<void> }).begun = begun.promise;
      handlers.set("read-all-notes", async (...args) => {
        handlers.set("read-all-notes", read);
        begun.resolve();
        await arrived.promise;
        process.getBuiltinModule("node:fs").writeFileSync(file, text);
        const notes = await read(...args);
        edited.resolve();
        await saved.promise;
        return notes;
      });
      handlers.set("write-note", async (...args) => {
        handlers.set("write-note", write);
        arrived.resolve();
        await edited.promise;
        try {
          return await write(...args);
        } finally {
          saved.resolve();
        }
      });
    },
    { file, text },
  );
  return () => h.app.evaluate(() => (globalThis as unknown as { begun: Promise<void> }).begun);
}

/** Both versions are on disk, and both still open with their text after a restart. */
async function expectBoth(h: AppHandle, mine: string) {
  const both = { "Essay.md": THEIRS, [copyOf("Essay")]: mine };
  const disk = () => Object.fromEntries(mdFiles(h.vault).map((f) => [f, h.vault.read(f)]));
  expect(disk()).toEqual(both);
  await h.restart();
  // By its whole name: "Essay" is also the start of its copy's.
  const row = (title: string) =>
    h.page.locator('[role="treeitem"]').filter({ has: h.page.getByText(title, { exact: true }) });
  await row("Essay").click();
  await expect.poll(() => editorText(h.page)).toContain("Theirs, from Dropbox.");
  await row(copyOf("Essay").replace(/\.md$/, "")).click();
  await expect.poll(() => editorText(h.page)).toContain(mine.trim());
  expect(disk()).toEqual(both);
}

test("A1: another note deleted outside, the open one edited outside, then the app left: both edits survive", async () => {
  const h = await launchApp({ "Essay.md": "Start.\n", "Other.md": "Other.\n" });
  try {
    await h.openNote("Essay");
    const reread = await editDuringReread(h, h.vault.file("Essay.md"), THEIRS);
    fs.unlinkSync(h.vault.file("Other.md"));
    await reread.begun();
    await typeAtEnd(h.page, " mine");
    await reread.edit();
    await sleep(40); // the window has the answer; the watcher waits 300 ms for Essay
    await h.page.evaluate(() => window.dispatchEvent(new Event("blur")));
    await sleep(SETTLE_MS * 2);
    await expectBoth(h, "Start. mine\n");
  } finally {
    await h.close();
  }
});

test("A2: the same, only typing, the save falling due while the vault is re-read: both edits survive", async () => {
  const h = await launchApp({ "Essay.md": "Start.\n", "Other.md": "Other.\n" });
  try {
    await h.openNote("Essay");
    const rereadBegun = await editAsTheSaveArrives(h, h.vault.file("Essay.md"), THEIRS);
    fs.unlinkSync(h.vault.file("Other.md"));
    await rereadBegun();
    await typeAtEnd(h.page, " mine");
    await sleep(SETTLE_MS * 3);
    await expectBoth(h, "Start. mine\n");
  } finally {
    await h.close();
  }
});

test("A3: the same after an earlier save this session, when Version History would not hold the edit either", async () => {
  const h = await launchApp({ "Essay.md": "Start.\n", "Other.md": "Other.\n" });
  try {
    await h.openNote("Essay");
    await typeAtEnd(h.page, " saved");
    await expect.poll(() => h.vault.read("Essay.md")).toBe("Start. saved\n");
    await sleep(SETTLE_MS);
    const reread = await editDuringReread(h, h.vault.file("Essay.md"), THEIRS);
    fs.unlinkSync(h.vault.file("Other.md"));
    await reread.begun();
    await typeAtEnd(h.page, " mine");
    await reread.edit();
    await sleep(40);
    await h.page.evaluate(() => window.dispatchEvent(new Event("blur")));
    await sleep(SETTLE_MS * 2);
    await expectBoth(h, "Start. saved mine\n");
  } finally {
    await h.close();
  }
});

test("B: no delete at all: a save on its way when the watcher reads the outside edit: both survive", async () => {
  const h = await launchApp({ "Essay.md": "Start.\n" });
  try {
    await h.openNote("Essay");
    const release = await holdSaves(h);
    await typeAtEnd(h.page, " mine");
    await sleep(900); // the save has been sent
    h.vault.write("Essay.md", THEIRS);
    await sleep(700); // the watcher has read it
    await release();
    await sleep(SETTLE_MS * 2);
    await expectBoth(h, "Start. mine\n");
  } finally {
    await h.close();
  }
});

for (const [name, change] of [
  ["C1: the file edited outside", "edit"],
  ["C2: the file renamed outside", "rename"],
] as const)
  test(`${name} while the app's save is writing its temp file: nothing is lost or doubled`, async () => {
    const h = await launchApp({ "Essay.md": "Start.\n" });
    try {
      await h.openNote("Essay");
      await h.app.evaluate(
        (_, { change, file, to, text }) => {
          const f = process.getBuiltinModule("node:fs");
          const sync = f.fsyncSync;
          f.fsyncSync = (fd: number) => {
            sync(fd);
            if (!f.existsSync(file.replace("Essay.md", ".~Essay.md.tmp"))) return;
            f.fsyncSync = sync;
            if (change === "edit") f.writeFileSync(file, text);
            else f.renameSync(file, to);
          };
        },
        { change, file: h.vault.file("Essay.md"), to: h.vault.file("Moved.md"), text: THEIRS },
      );
      await typeAtEnd(h.page, " mine");
      await sleep(SETTLE_MS * 3);
      if (change === "edit") await expectBoth(h, "Start. mine\n");
      else
        expect(mdFiles(h.vault).map((f) => [f, h.vault.read(f)])).toEqual([
          ["Moved.md", "Start. mine\n"],
        ]);
    } finally {
      await h.close();
    }
  });

test("D: typing on through many saves and a re-read of the vault makes no copy", async () => {
  const h = await launchApp({ "Essay.md": "Start.\n", "Other.md": "Other.\n" });
  try {
    await h.openNote("Essay");
    let typed = "";
    for (let i = 0; i < 12; i++) {
      if (i === 6) fs.unlinkSync(h.vault.file("Other.md"));
      await typeAtEnd(h.page, ` word${i}`);
      typed += ` word${i}`;
      await sleep(350 + i * 35); // around the save's own debounce, either side of it
    }
    await sleep(SETTLE_MS * 2);
    expect(mdFiles(h.vault).map((f) => [f, h.vault.read(f)])).toEqual([
      ["Essay.md", `Start.${typed}\n`],
    ]);
  } finally {
    await h.close();
  }
});
