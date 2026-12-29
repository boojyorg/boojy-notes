import { describe, expect, it } from "vitest";
import { FolderLost, folderFiles } from "../../src/phone/folderFiles";
import { createPhoneVault, forgetSync } from "../../src/phone/phoneVault";
import { routedFiles } from "../../src/phone/routedFiles";
import { contentHash } from "../../src/sync/contentHash";
import { syncPass } from "../../src/sync/engine";
import type { Note } from "../../src/types/notes";
import { markdownToBlocks } from "../../src/utils/markdown";
import { FakeDropbox } from "../sync/fakes";
import { fakeFolderAccess, routedMemory } from "./folderMemory";
import { memoryFiles } from "./memoryFiles";

const note = (id: string, title: string, text: string, folder: string | null = null): Note => ({
  id,
  title,
  folder,
  content: { title, blocks: markdownToBlocks(text) },
});
const bytes = (text: string) => new TextEncoder().encode(text);
const open = () => {
  const files = routedMemory(memoryFiles)();
  return { files, fake: files.fake, vault: createPhoneVault(files) };
};

/**
 * A call to Android per file is about 30 ms in a picked folder: 500 notes
 * read one at a time took a quarter of a minute on a Pixel 8a.
 */
describe("the vault in a picked folder", () => {
  it("reads every note at start in two calls, however many notes and folders", async () => {
    const { fake, vault } = open();
    for (let i = 0; i < 60; i++) fake.outside.put(`f${i % 12}/Note ${i}.md`, bytes(`text ${i}`));
    fake.calls.length = 0;
    const notes = Object.values(await vault.api.readAllNotes());
    expect(notes).toHaveLength(60);
    expect(notes.find((n) => n.title === "Note 7")).toMatchObject({ folder: "f7" });
    expect(fake.calls.filter((c) => c !== "list")).toEqual(["walk", "readMany 60"]);
    expect(fake.calls.filter((c) => c === "list").length).toBeLessThanOrEqual(1);
  });

  it("hashes what changed for a sync pass in one read, and nothing when nothing changed", async () => {
    const { fake, vault } = open();
    for (let i = 0; i < 30; i++) fake.outside.put(`Note ${i}.md`, bytes(`text ${i}`));
    const pass = async () => {
      fake.calls.length = 0;
      const { files } = await vault.store.list();
      for (const f of files) await vault.store.hash?.(f);
      return fake.calls.filter((c) => c.startsWith("readMany"));
    };
    expect(await pass()).toEqual(["readMany 30"]);
    expect(await pass()).toEqual([]);
    fake.outside.put("Note 3.md", bytes("changed by another app"));
    expect(await pass()).toEqual(["readMany 1"]);
  });

  it("tells whether it holds any file by one listing, reading and keeping nothing", async () => {
    const { files, fake, vault } = open();
    fake.outside.put(".boojy/pinned.json", bytes("{}"));
    expect(await vault.store.holdsFiles()).toBe(false);
    fake.outside.put("a/b/Note.md", bytes("text"));
    fake.calls.length = 0;
    expect(await vault.store.holdsFiles()).toBe(true);
    expect(fake.calls).toEqual(["walk"]);
    expect(await files.list("state")).toEqual([]);
  });

  // A start that read the whole vault before its first pass could bring a
  // note down: seconds, growing with every note and picture.
  describe("the hashes kept between starts", () => {
    const passOn = async (
      files: ReturnType<typeof open>["files"],
      now?: () => number,
    ): Promise<string[]> => {
      const vault = createPhoneVault(files, now ? { now } : {});
      files.fake.calls.length = 0;
      const listed = await vault.store.list();
      for (const f of listed.files) await vault.store.hash?.(f);
      return files.fake.calls.filter((c) => c.startsWith("readMany"));
    };

    it("spare a new start the reading, but for what changed while the app was closed", async () => {
      const { files, fake } = open();
      for (let i = 0; i < 30; i++) fake.outside.put(`Note ${i}.md`, bytes(`text ${i}`));
      expect(await passOn(files)).toEqual(["readMany 30"]);
      expect(await passOn(files)).toEqual([]);
      fake.outside.put("Note 3.md", bytes("changed by another app"));
      fake.outside.put("New.md", bytes("made by another app"));
      expect(await passOn(files)).toEqual(["readMany 2"]);
    });

    it("are not believed for a file modified as they were saved", async () => {
      const { files, fake } = open();
      for (let i = 0; i < 30; i++) fake.outside.put(`Note ${i}.md`, bytes(`text ${i}`));
      // The fake's modified times are small counts: saved at 100, none is safely before.
      expect(await passOn(files, () => 100)).toEqual(["readMany 30"]);
      expect(await passOn(files)).toEqual(["readMany 30"]);
    });

    // Each hash keeps the time of its own listing: saved again with later
    // ones, a hash taken of a fresh file must not come to look settled.
    it("stay unbelieved for a fresh file however often they are saved again", async () => {
      const { files, fake } = open();
      for (let i = 0; i < 30; i++) fake.outside.put(`Note ${i}.md`, bytes(`text ${i}`));
      let clock = 100;
      const vault = createPhoneVault(files, { now: () => clock });
      await vault.store.list();
      clock = Date.now();
      fake.outside.put("Later.md", bytes("made later"));
      await vault.store.list();
      expect(await passOn(files)).toEqual(["readMany 30"]);
    });

    it("are read again when the kept file is damaged", async () => {
      const { files, fake } = open();
      for (let i = 0; i < 3; i++) fake.outside.put(`Note ${i}.md`, bytes(`text ${i}`));
      await passOn(files);
      await files.write("state/hashes.json", bytes("{not json"));
      expect(await passOn(files)).toEqual(["readMany 3"]);
    });
  });

  // Every start read every note in full before Home could list one: with
  // 300 notes, most of a second on a Pixel 8a.
  describe("the notes' text kept between starts", () => {
    type Files = ReturnType<typeof open>["files"];
    const start = async (files: Files, opts: Parameters<typeof createPhoneVault>[1] = {}) => {
      const vault = createPhoneVault(files, opts);
      files.fake.calls.length = 0;
      const notes = Object.values(await vault.api.readAllNotes());
      const reads = files.fake.calls.filter((c) => c.startsWith("readMany"));
      await vault.textsKept();
      return { vault, reads, text: (title: string) => textOf(notes, title), count: notes.length };
    };
    /** How many files the reads were of, whatever number of answers they took. */
    const filesRead = (reads: string[]) =>
      reads.reduce((sum, call) => sum + Number(call.split(" ")[1]), 0);
    const textOf = (notes: Note[], title: string) =>
      notes
        .find((n) => n.title === title)
        ?.content.blocks.map((b) => b.text)
        .join("|");
    const kept = async (files: Files) =>
      JSON.parse(new TextDecoder().decode((await files.read("state/notes.json")) as Uint8Array));
    const thirty = () => {
      const { files, fake } = open();
      for (let i = 0; i < 30; i++) fake.outside.put(`Note ${i}.md`, bytes(`text ${i}`));
      return { files, fake };
    };

    it("spares every later start the reading, but for what changed while the app was closed", async () => {
      const { files, fake } = thirty();
      expect((await start(files)).reads).toEqual(["readMany 30"]);
      const second = await start(files);
      expect(second.reads).toEqual([]);
      expect([second.count, second.text("Note 7")]).toEqual([30, "text 7"]);
      expect((await start(files)).reads).toEqual([]);
      fake.outside.put("Note 3.md", bytes("changed by another app"));
      fake.outside.put("New.md", bytes("made by another app"));
      fake.outside.remove("Note 9.md");
      const fourth = await start(files);
      expect(fourth.reads).toEqual(["readMany 2"]);
      expect(fourth.count).toBe(30);
      expect(fourth.text("Note 3")).toBe("changed by another app");
      expect(fourth.text("New")).toBe("made by another app");
      expect(fourth.text("Note 9")).toBeUndefined();
      expect(Object.keys((await kept(files)).notes)).not.toContain("vault/Note 9.md");
      // And the start after that one reads nothing again.
      const fifth = await start(files);
      expect([fifth.reads, fifth.text("Note 3")]).toEqual([[], "changed by another app"]);
    });

    it("gives the note the same id, and takes a save of it", async () => {
      const { files, fake } = thirty();
      const first = await start(files);
      const id = Object.values(await first.vault.api.readAllNotes()).find(
        (n) => n.title === "Note 4",
      )?.id;
      const { vault } = await start(files);
      const again = Object.values(await vault.api.readAllNotes()).find((n) => n.title === "Note 4");
      expect(again?.id).toBe(id);
      expect(
        await vault.api.writeNote(note(id as string, "Note 4", "edited here")),
      ).not.toMatchObject({ stale: true });
      expect(new TextDecoder().decode(fake.snapshot().get("Note 4.md") as Uint8Array)).toBe(
        "edited here",
      );
      // The save changed the file: the next start reads it, and no other.
      const next = await start(files);
      expect([next.reads, next.text("Note 4")]).toEqual([["readMany 1"], "edited here"]);
    });

    it("is not believed for a file modified as it was kept, however often it is kept again", async () => {
      const { files } = thirty();
      // The fake's modified times are small counts: read at 100, none is safely before.
      expect((await start(files, { now: () => 100 })).reads).toEqual(["readMany 30"]);
      expect((await start(files, { now: () => 100 })).reads).toEqual(["readMany 30"]);
      expect((await start(files)).reads).toEqual(["readMany 30"]);
      expect((await start(files)).reads).toEqual([]);
    });

    // Wrong text could only come from a file changed at one size and time:
    // even then a save reads the file first, and never goes over it.
    it("is only a way round a read: a save over text it got wrong is refused", async () => {
      const { files, fake } = thirty();
      await start(files);
      const file = await kept(files);
      file.notes["vault/Note 4.md"].text = "not what the file holds";
      await files.write("state/notes.json", bytes(JSON.stringify(file)));
      const { vault, text } = await start(files);
      expect(text("Note 4")).toBe("not what the file holds");
      const id =
        (await kept(files)) &&
        Object.entries(
          JSON.parse(
            new TextDecoder().decode((await files.read("state/ids.json")) as Uint8Array),
          ) as Record<string, string>,
        ).find(([, rel]) => rel === "Note 4.md")?.[0];
      expect(await vault.api.writeNote(note(id as string, "Note 4", "mine"))).toMatchObject({
        stale: true,
      });
      expect(new TextDecoder().decode(fake.snapshot().get("Note 4.md") as Uint8Array)).toBe(
        "text 4",
      );
    });

    it("is read from the files when what was kept is damaged, or another folder's", async () => {
      const { files } = thirty();
      await start(files, { place: "one" });
      expect((await start(files, { place: "one" })).reads).toEqual([]);
      const other = await start(files, { place: "another" });
      expect([other.reads, other.text("Note 7")]).toEqual([["readMany 30"], "text 7"]);
      await files.write("state/notes.json", bytes("{not json"));
      const damaged = await start(files, { place: "another" });
      expect([damaged.reads, damaged.text("Note 7")]).toEqual([["readMany 30"], "text 7"]);
      expect((await start(files, { place: "another" })).reads).toEqual([]);
    });

    // A sync tool can leave new text at the old size and time. The thorough
    // look finds it; the text kept for that stamp must go too, or every later
    // start showed the old text again.
    it("is forgotten for a file the thorough look found changed at one size and time", async () => {
      const { files, fake } = thirty();
      await start(files);
      const { vault, text } = await start(files);
      expect(vault.textsBelieved()).toBe(true);
      fake.outside.put("Note 4.md", bytes("TEXT 4"), { quiet: true });
      expect(text("Note 4")).toBe("text 4");
      const changed: string[] = [];
      vault.api.onFileChanged((n) => changed.push(n.title));
      await vault.checkOutside({ thorough: true });
      expect(changed).toEqual(["Note 4"]);
      await vault.textsKept();
      const next = await start(files);
      expect([next.reads, next.text("Note 4")]).toEqual([["readMany 1"], "TEXT 4"]);
    });

    it("says a start read every note when it did, and writes nothing for a later read that found nothing new", async () => {
      const { files } = thirty();
      const writes: string[] = [];
      const write = files.write.bind(files);
      files.write = async (path, data) => {
        if (path === "state/notes.json") writes.push(path);
        return write(path, data);
      };
      const { vault } = await start(files);
      expect(vault.textsBelieved()).toBe(false);
      expect(writes).toHaveLength(1);
      // The editor asks for every note again, as it does when one is deleted.
      for (let i = 0; i < 3; i++) await vault.api.readAllNotes();
      await vault.textsKept();
      expect(writes).toHaveLength(1);
    });

    it("leaves no other folder's text behind, though this one holds no note", async () => {
      const { files } = thirty();
      await start(files, { place: "one" });
      expect(await files.exists("state/notes.json")).toBe(true);
      const empty = open();
      await empty.files.write(
        "state/notes.json",
        (await files.read("state/notes.json")) as Uint8Array,
      );
      await start(empty.files, { place: "another" });
      expect(await empty.files.exists("state/notes.json")).toBe(false);
    });

    it("is not kept for more notes than it is worth keeping", async () => {
      const { files, fake } = open();
      // Each small enough for the fake's bridge, together past the limit.
      const big = `\`\`\`\n${"a line of code\n".repeat(4_000)}\`\`\`\n`;
      for (let i = 0; i < 110; i++) fake.outside.put(`Big ${i}.md`, bytes(big));
      expect(filesRead((await start(files)).reads)).toBe(110);
      expect(await files.exists("state/notes.json")).toBe(false);
      expect(filesRead((await start(files)).reads)).toBe(110);
    });
  });

  it("saves, renames by capitals alone, deletes and restores a note, each seen in the folder", async () => {
    const { fake, vault } = open();
    await vault.api.writeNote(note("n1", "shopping", "eggs", "Home"));
    expect([...fake.snapshot().keys()].sort()).toEqual(["Home", "Home/shopping.md"]);
    await vault.api.readAllNotes();
    expect(await vault.api.writeNote(note("n1", "Shopping", "eggs", "Home"))).toEqual({
      title: "Shopping",
    });
    expect([...fake.snapshot().keys()].sort()).toEqual(["Home", "Home/Shopping.md"]);
    await vault.api.trashNote("n1");
    expect([...fake.snapshot().keys()]).toEqual(["Home"]);
    expect(await vault.api.restoreDeletedNote("n1")).toMatchObject({ id: "n1", title: "Shopping" });
    expect(fake.snapshot().has("Home/Shopping.md")).toBe(true);
  });
});

/**
 * A picked folder is other apps' too (a file manager, a sync tool), and
 * Android sends no word of their changes: the vault looks.
 */
describe("what another app changes in the folder", () => {
  const watched = async (seed: Record<string, string> = {}) => {
    const o = open();
    for (const [path, text] of Object.entries(seed)) o.fake.outside.put(path, bytes(text));
    const notes = Object.values(await o.vault.api.readAllNotes());
    const events: string[] = [];
    o.vault.api.onFileChanged((n) => events.push(`changed ${n.id} ${n.title}`));
    o.vault.api.onFileMoved((n) => events.push(`moved ${n.id} ${n.folder ?? ""}/${n.title}`));
    o.vault.api.onFileDeleted(() => events.push("deleted"));
    o.vault.api.onFoldersChanged(() => events.push("folders"));
    const idOf = (title: string) => notes.find((n) => n.title === title)?.id as string;
    return { ...o, events, idOf };
  };
  const textOf = (n: Note | undefined) => n?.content.blocks.map((b) => b.text).join("\n");

  it("reaches the editor: a note edited, one added, one removed", async () => {
    const { fake, vault, events, idOf } = await watched({ "A.md": "one", "B.md": "two" });
    fake.outside.put("A.md", bytes("one, edited elsewhere"));
    fake.outside.put("C.md", bytes("three"));
    fake.outside.remove("B.md");
    await vault.checkOutside();
    expect(events).toContain(`changed ${idOf("A")} A`);
    expect(events.some((e) => /^changed \S+ C$/.test(e))).toBe(true);
    expect(events).toContain("deleted");
    const after = await vault.api.readAllNotes();
    expect(
      Object.values(after)
        .map((n) => n.title)
        .sort(),
    ).toEqual(["A", "C"]);
    expect(textOf(after[idOf("A")])).toBe("one, edited elsewhere");
  });

  it("says nothing when nothing changed, and reads no file to know it", async () => {
    const { fake, vault, events } = await watched({ "A.md": "one", "B.md": "two" });
    fake.calls.length = 0;
    await vault.checkOutside();
    expect(events).toEqual([]);
    expect(fake.calls.filter((c) => c.startsWith("readMany"))).toEqual([]);
  });

  it("never takes the app's own save for another app's", async () => {
    const { vault, events, idOf } = await watched({ "A.md": "one" });
    await vault.api.writeNote(note(idOf("A"), "A", "typed here"));
    await vault.checkOutside({ thorough: true });
    expect(events).toEqual([]);
  });

  it("follows a note renamed or moved elsewhere: the same note, not a new one", async () => {
    const { fake, vault, events, idOf } = await watched({ "A.md": "one", "B.md": "two" });
    fake.outside.rename("A.md", "Trips/Alps.md");
    await vault.checkOutside();
    expect(events).toContain(`moved ${idOf("A")} Trips/Alps`);
    expect(events).not.toContain("deleted");
    // The next save lands at the new name, not beside it under the old one.
    await vault.api.writeNote(note(idOf("A"), "Alps", "one more", "Trips"));
    expect([...fake.snapshot().keys()].sort()).toEqual(["B.md", "Trips", "Trips/Alps.md"]);
  });

  // Two notes with one text: which went where can't be told, so neither is guessed.
  it("guesses no rename between notes that hold the same text", async () => {
    const { fake, vault, events } = await watched({ "A.md": "same", "B.md": "same" });
    fake.outside.rename("A.md", "C.md");
    fake.outside.rename("B.md", "D.md");
    await vault.checkOutside();
    expect(events.filter((e) => e.startsWith("moved"))).toEqual([]);
    expect(events.filter((e) => e.startsWith("changed"))).toHaveLength(2);
  });

  // As Syncthing leaves a file: new text, the old size and modified time.
  it("finds an edit that kept the file's size and time, on the thorough look only", async () => {
    const { fake, vault, events, idOf } = await watched({ "A.md": "cat", "B.md": "two" });
    fake.outside.put("A.md", bytes("dog"), { quiet: true });
    await vault.checkOutside();
    expect(events).toEqual([]);
    await vault.checkOutside({ thorough: true });
    expect(events).toEqual([`changed ${idOf("A")} A`]);
    // Sync is told too: the hash it kept for that stamp is the old text's.
    await vault.store.list();
    expect(await vault.store.hash?.("A.md")).toBe(await contentHash(bytes("dog")));
  });

  it("refuses a save waiting on a note changed elsewhere, so the editor keeps both", async () => {
    const { fake, vault, events, idOf } = await watched({ "A.md": "one" });
    fake.outside.put("A.md", bytes("theirs"));
    const save = vault.api.writeNote(note(idOf("A"), "A", "mine"));
    await vault.checkOutside();
    expect(await save).toMatchObject({ stale: true });
    expect(events).toEqual([]);
    expect(new TextDecoder().decode(fake.snapshot().get("A.md") as Uint8Array)).toBe("theirs");
  });

  it("refuses a save asked for before the look that took the other app's text", async () => {
    const { fake, vault, idOf } = await watched({ "A.md": "one" });
    fake.outside.put("A.md", bytes("theirs"));
    const look = vault.checkOutside();
    const save = vault.api.writeNote(note(idOf("A"), "A", "mine"));
    await look;
    expect(await save).toMatchObject({ stale: true });
  });

  // The window re-reads every note after an outside delete. Counted as seen,
  // the edit that read finds would be written over by a save of older text.
  it("tells the editor of an edit a re-read of every note finds, before it answers", async () => {
    const { fake, vault, events, idOf } = await watched({ "A.md": "one", "B.md": "two" });
    fake.outside.put("A.md", bytes("theirs"));
    const reread = vault.api.readAllNotes().then(() => events.push("answered"));
    const save = vault.api.writeNote(note(idOf("A"), "A", "mine"));
    await reread;
    expect(events).toEqual([`changed ${idOf("A")} A`, "answered"]);
    expect(await save).toMatchObject({ stale: true });
    expect(new TextDecoder().decode(fake.snapshot().get("A.md") as Uint8Array)).toBe("theirs");
  });

  it("lets a save through between the thorough look's batches", async () => {
    const seed: Record<string, string> = {};
    for (let i = 0; i < 250; i++) seed[`Note ${i}.md`] = `text ${i}`;
    const { fake, vault, idOf } = await watched(seed);
    fake.calls.length = 0;
    const look = vault.checkOutside({ thorough: true });
    const save = vault.api.writeNote(note(idOf("Note 7"), "Note 7", "typed meanwhile"));
    await Promise.all([look, save]);
    const reads = fake.calls.filter((c) => c.startsWith("readMany") || c === "write");
    expect(reads.indexOf("write")).toBeLessThan(reads.length - 1);
    expect(reads.filter((c) => c.startsWith("readMany")).length).toBeGreaterThan(1);
  });

  it("tells the editor of a folder made elsewhere", async () => {
    const { fake, vault, events } = await watched({ "A.md": "one" });
    fake.outside.put("Trips/.keep", bytes(""));
    await vault.checkOutside();
    expect(events).toEqual(["folders"]);
  });

  // Listed as empty, every note looked deleted: the editor emptied, and sync
  // would have deleted them all from Dropbox.
  it("takes a folder that is gone for an error, never for an empty one", async () => {
    const { fake, vault, events } = await watched({ "A.md": "one", "B.md": "two" });
    fake.outside.lose();
    await expect(vault.checkOutside()).rejects.toThrow(FolderLost);
    await expect(vault.store.list()).rejects.toThrow(FolderLost);
    await expect(vault.api.readAllNotes()).rejects.toThrow(FolderLost);
    expect(events).toEqual([]);
  });
});

/**
 * The folder was lost and another chosen in its place, as a start does it
 * (`install.ts`): the app's own files are the same, the folder is not. The
 * real vault and the real engine, against a stand-in Dropbox.
 */
describe("a notes folder chosen again, as sync sees it", () => {
  const NOTES = { "A.md": "alpha", "Ideas/B.md": "beta", "C.md": "gamma" };
  /** The vault over `priv` and a folder of its own. */
  const vaultIn = (priv: ReturnType<typeof memoryFiles>) => {
    const fake = fakeFolderAccess({ priv });
    const folder = folderFiles({ tree: "tree", root: "root" }, priv, fake.plugin);
    return { fake, vault: createPhoneVault(routedFiles(priv, folder, "vault")) };
  };
  const settle = async (vault: ReturnType<typeof createPhoneVault>, dropbox: FakeDropbox) => {
    for (let i = 0; i < 6; i++) {
      if (!(await syncPass({ local: vault.store, remote: dropbox })).again) return;
    }
    throw new Error("sync never settled");
  };
  const synced = async () => {
    const priv = memoryFiles();
    const dropbox = new FakeDropbox();
    for (const [path, text] of Object.entries(NOTES)) await dropbox.macWrite(path, text);
    const { fake, vault } = vaultIn(priv);
    await settle(vault, dropbox);
    return { priv, dropbox, fake, vault };
  };
  const holds = (fake: ReturnType<typeof fakeFolderAccess>) =>
    Object.fromEntries(
      [...fake.snapshot()]
        .filter(([, v]) => v !== "dir")
        .map(([path, v]) => [path, new TextDecoder().decode(v as Uint8Array)]),
    );

  it("an empty folder is filled from Dropbox, and nothing is deleted there", async () => {
    const { priv, dropbox } = await synced();
    await forgetSync(priv);
    const { fake, vault } = vaultIn(priv);
    await settle(vault, dropbox);
    expect(dropbox.paths()).toEqual(Object.keys(NOTES).sort());
    expect(holds(fake)).toEqual(NOTES);
    expect(
      Object.values(await vault.api.readAllNotes())
        .map((n) => n.title)
        .sort(),
    ).toEqual(["A", "B", "C"]);
  });

  // No screen says the folder was lost, so sync's record still stands: read
  // as deletions, every note would go from Dropbox.
  for (const [how, startOver] of [
    [
      "emptied by another app",
      async (env: Awaited<ReturnType<typeof synced>>) => {
        for (const path of Object.keys(NOTES)) env.fake.outside.remove(path);
        await env.vault.checkOutside({ thorough: true });
        return env;
      },
    ],
    [
      "made again under its old name while the app was closed",
      async (env: Awaited<ReturnType<typeof synced>>) => vaultIn(env.priv),
    ],
  ] as const) {
    it(`a folder ${how}: Dropbox keeps every note, and they come back when asked for`, async () => {
      const env = await synced();
      const { fake, vault } = await startOver(env);
      const pass = (allMissing?: "keep") =>
        syncPass({ local: vault.store, remote: env.dropbox, allMissing });
      for (let i = 0; i < 3; i++) {
        expect((await pass()).attention).toMatchObject([{ kind: "all-missing", count: 3 }]);
      }
      expect(env.dropbox.calls).not.toContain("remove");
      expect(env.dropbox.paths()).toEqual(Object.keys(NOTES).sort());
      expect((await pass("keep")).attention).toEqual([]);
      await settle(vault, env.dropbox);
      expect(holds(fake)).toEqual(NOTES);
      expect(env.dropbox.paths()).toEqual(Object.keys(NOTES).sort());
    });
  }

  it("a folder holding other notes is merged: each side's notes reach the other", async () => {
    const { priv, dropbox } = await synced();
    await forgetSync(priv);
    const { fake, vault } = vaultIn(priv);
    fake.outside.put("A.md", bytes("alpha"));
    fake.outside.put("Old.md", bytes("only in this folder"));
    await settle(vault, dropbox);
    expect(holds(fake)).toEqual({ ...NOTES, "Old.md": "only in this folder" });
    expect(dropbox.paths()).toEqual([...Object.keys(NOTES), "Old.md"].sort());
  });
});

/**
 * A save that failed stays in the folder's journal under the path it was
 * for. Saved next under another path, or deleted with no file yet, that
 * entry would make a note nobody has at the next start.
 */
describe("a note whose save failed, saved or deleted elsewhere", () => {
  /** A new note whose first save Android refused; `again` is the next start. */
  const failedFirstSave = async () => {
    const { files, fake, vault } = open();
    const create = fake.plugin.create;
    fake.plugin.create = async () => {
      throw new Error("no room");
    };
    await expect(vault.api.writeNote(note("n1", "Untitled", "first words"))).rejects.toThrow();
    fake.plugin.create = create;
    const again = () =>
      routedFiles(
        files.priv,
        folderFiles({ tree: "tree", root: "root" }, files.priv, fake.plugin),
        "vault",
      ).recover("vault");
    return { fake, vault, again };
  };

  it("leaves no second note when it is saved next under another name", async () => {
    const { fake, vault, again } = await failedFirstSave();
    await vault.api.writeNote(note("n1", "Trip", "first words, and more"));
    await again();
    expect([...fake.snapshot().keys()]).toEqual(["Trip.md"]);
  });

  it("does not come back when it is deleted before it has a file", async () => {
    const { fake, vault, again } = await failedFirstSave();
    expect(await vault.api.trashNote("n1")).toEqual({ missing: true });
    await again();
    expect([...fake.snapshot().keys()]).toEqual([]);
  });

  it("is still finished at the next start when nothing else happened to it", async () => {
    const { fake, again } = await failedFirstSave();
    await again();
    expect([...fake.snapshot().keys()]).toEqual(["Untitled.md"]);
  });
});

describe("pinned notes in a picked folder", () => {
  it("are kept in the folder's own `.boojy/pinned.json`, shown to a sync pass, and no other hidden file is", async () => {
    const { fake, vault } = open();
    fake.outside.put("Plan.md", bytes("plan"));
    fake.outside.put(".boojy/other.json", bytes("{}"));
    const [id] = Object.keys(await vault.api.readAllNotes());
    expect(await vault.api.togglePin(id)).toEqual([id]);
    expect(await vault.api.readPins()).toEqual([id]);
    expect((await vault.store.list()).files).toEqual(["Plan.md", ".boojy/pinned.json"]);
    const dropbox = new FakeDropbox();
    await syncPass({ local: vault.store, remote: dropbox });
    expect(dropbox.paths()).toEqual([".boojy/pinned.json", "Plan.md"]);
    // Changed on the Mac: the phone's list follows.
    await dropbox.macWrite(".boojy/pinned.json", '{"version":1,"pinned":[]}');
    await syncPass({ local: vault.store, remote: dropbox });
    expect(await vault.api.readPins()).toEqual([]);
  });
});
