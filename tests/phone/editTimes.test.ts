import { describe, expect, it, vi } from "vitest";
import { folderFiles } from "../../src/phone/folderFiles";
import { copyNotes } from "../../src/phone/moveToFolder";
import { createPhoneVault } from "../../src/phone/phoneVault";
import { routedFiles } from "../../src/phone/routedFiles";
import { syncPass } from "../../src/sync/engine";
import type { Note, NoteData } from "../../src/types/notes";
import { markdownToBlocks } from "../../src/utils/markdown";
import { recentlyEdited } from "../../src/utils/recentCards";
import { FakeDropbox } from "../sync/fakes";
import { fakeFolderAccess } from "./folderMemory";
import { memoryFiles } from "./memoryFiles";

/**
 * Home's cards after sync, as a person meets them: the real vault and the
 * real engine against a stand-in Dropbox, on a clock the test turns. A file
 * lands on the phone stamped with the moment it landed; the card must show
 * when its words were last edited, wherever that was.
 */
const HOUR = 60 * 60 * 1000;
const T0 = Date.UTC(2026, 11, 1, 9);
const bytes = (text: string) => new TextEncoder().encode(text);
const note = (id: string, title: string, text: string, folder: string | null = null): Note => ({
  id,
  title,
  folder,
  content: { title, blocks: markdownToBlocks(text) },
});

function phone(kind: "the app's storage" | "a picked folder", { untimed = false } = {}) {
  const at = { now: T0 + 100 * HOUR };
  const clock = () => at.now;
  const priv = memoryFiles({ clock });
  // `untimed`: a folder whose provider tells no modified time.
  const fake = fakeFolderAccess({ clock: untimed ? () => 0 : clock, priv });
  const tree = { tree: "tree", root: "root" };
  const files = () =>
    kind === "a picked folder"
      ? routedFiles(priv, folderFiles(tree, priv, fake.plugin), "vault")
      : priv;
  const dropbox = new FakeDropbox();
  const start = () => createPhoneVault(files(), { now: clock });
  const env = {
    at,
    priv,
    fake,
    tree,
    clock,
    dropbox,
    vault: start(),
    /** The app closed and opened again: only what is on disk is known. */
    async restart() {
      await env.vault.textsKept();
      at.now += HOUR;
      env.vault = start();
    },
    async sync() {
      for (let i = 0; i < 6; i++) {
        at.now += 1000;
        if (!(await syncPass({ local: env.vault.store, remote: dropbox })).again) return;
      }
      throw new Error("sync never settled");
    },
    notes: () => env.vault.api.readAllNotes(),
    async recents() {
      const notes = await env.notes();
      return recentlyEdited(notes, {}).map((id) => notes[id].title);
    },
    async idOf(title: string) {
      const found = Object.values(await env.notes()).find((n) => n.title === title);
      return found?.id as string;
    },
  };
  return env;
}

/** Three notes in Dropbox, edited in an order no name or listing shares, then a first sync. */
async function firstSynced(...args: Parameters<typeof phone>) {
  const env = phone(...args);
  await env.dropbox.macWrite("Apple.md", "a", T0 + 2 * HOUR);
  await env.dropbox.macWrite("Bread.md", "b", T0 + 3 * HOUR);
  await env.dropbox.macWrite("Work/Cheese.md", "c", T0 + 1 * HOUR);
  await env.sync();
  return env;
}

describe.each(["the app's storage", "a picked folder"] as const)("recent notes in %s", (kind) => {
  it("after a first sync are in the order they were edited, and after a restart", async () => {
    const env = phone(kind);
    const told: NoteData = {};
    env.vault.api.onFileChanged((n) => {
      told[n.id] = n;
    });
    await env.dropbox.macWrite("Apple.md", "a", T0 + 2 * HOUR);
    await env.dropbox.macWrite("Bread.md", "b", T0 + 3 * HOUR);
    await env.dropbox.macWrite("Work/Cheese.md", "c", T0 + 1 * HOUR);
    await env.sync();
    // As Home has them while the first sync runs, before any read.
    expect(recentlyEdited(told, {}).map((id) => told[id].title)).toEqual([
      "Bread",
      "Apple",
      "Cheese",
    ]);
    expect(await env.recents()).toEqual(["Bread", "Apple", "Cheese"]);
    await env.restart();
    expect(await env.recents()).toEqual(["Bread", "Apple", "Cheese"]);
    // From kept text, with no file read.
    await env.restart();
    expect(await env.recents()).toEqual(["Bread", "Apple", "Cheese"]);
  });

  it("follow a later download's own time, not its arrival", async () => {
    const env = await firstSynced(kind);
    await env.dropbox.macWrite("Old.md", "copied in, long unedited", T0);
    await env.dropbox.macWrite("Work/Cheese.md", "c, edited", T0 + 50 * HOUR);
    await env.sync();
    await env.restart();
    expect(await env.recents()).toEqual(["Cheese", "Bread", "Apple", "Old"]);
  });

  it("stay put through a move or rename, on either side", async () => {
    const env = await firstSynced(kind);
    env.dropbox.macMove("Work/Cheese.md", "Home/Cheese.md");
    await env.sync();
    const id = await env.idOf("Apple");
    await env.vault.api.writeNote(note(id, "Apple pie", "a", "Work"));
    await env.vault.api.renameFolder("Work", "Kitchen");
    await env.sync();
    expect(await env.recents()).toEqual(["Bread", "Apple pie", "Cheese"]);
    await env.restart();
    await env.sync();
    expect(await env.recents()).toEqual(["Bread", "Apple pie", "Cheese"]);
  });

  it("stay put when a note is deleted and put back, synced or not", async () => {
    const env = await firstSynced(kind);
    env.at.now = T0 + 200 * HOUR;
    await env.vault.api.writeNote(note("mine", "Mine", "written here"));
    env.at.now = T0 + 201 * HOUR;
    await env.vault.api.writeNote(note("later", "Later", "written after"));
    for (const id of [await env.idOf("Cheese"), "mine"]) {
      env.at.now += HOUR;
      await env.vault.api.trashNote(id);
      await env.restart();
      await env.vault.api.restoreDeletedNote(id);
    }
    await env.restart();
    expect(await env.recents()).toEqual(["Later", "Mine", "Bread", "Apple", "Cheese"]);
  });

  it("keep an offline edit's time, here and for the other devices", async () => {
    const env = await firstSynced(kind);
    const id = await env.idOf("Cheese");
    env.at.now = T0 + 200 * HOUR;
    await env.vault.api.writeNote(note(id, "Cheese", "edited on the train", "Work"));
    await env.dropbox.macWrite("Apple.md", "a, edited later", T0 + 210 * HOUR);
    env.at.now = T0 + 220 * HOUR;
    await env.restart();
    expect((await env.recents())[0]).toBe("Cheese");
    await env.sync();
    expect(await env.recents()).toEqual(["Apple", "Cheese", "Bread"]);
    expect(env.dropbox.files.get("work/cheese.md")?.modified).toBe(T0 + 200 * HOUR);
    await env.restart();
    expect(await env.recents()).toEqual(["Apple", "Cheese", "Bread"]);
  });

  it("put an edit made here first, over the time it was downloaded with", async () => {
    const env = await firstSynced(kind);
    const id = await env.idOf("Cheese");
    await env.vault.api.writeNote(note(id, "Cheese", "c, edited", "Work"));
    await env.restart();
    expect((await env.recents())[0]).toBe("Cheese");
  });

  it("are put right by the next pass when the app died before keeping the times", async () => {
    const env = await firstSynced(kind);
    await env.vault.textsKept();
    await env.priv.remove("state/edited.json");
    await env.restart();
    await env.vault.api.readAllNotes();
    const told = vi.fn();
    env.vault.api.onEditTimes(told);
    await env.sync();
    expect(Object.keys(told.mock.calls[0][0])).toHaveLength(3);
    expect(await env.recents()).toEqual(["Bread", "Apple", "Cheese"]);
    await env.sync();
    expect(told).toHaveBeenCalledTimes(1);
  });

  it("learn the times of notes synced by a version that kept none", async () => {
    const env = await firstSynced(kind);
    await env.vault.textsKept();
    await env.priv.remove("state/edited.json");
    const record = JSON.parse((await env.vault.store.loadRecord()) as string);
    delete record.timed;
    for (const file of Object.values<{ modified?: number }>(record.remote)) delete file.modified;
    await env.vault.store.saveRecord(JSON.stringify(record));
    await env.restart();
    env.dropbox.calls.length = 0;
    await env.sync();
    expect(env.dropbox.calls).toContain("list");
    expect(env.dropbox.calls).not.toContain("download");
    expect(await env.recents()).toEqual(["Bread", "Apple", "Cheese"]);
    env.dropbox.calls.length = 0;
    await env.sync();
    expect(env.dropbox.calls).not.toContain("list");
  });
});

describe("recent notes and other apps, in a picked folder", () => {
  it("puts a note another app edited first, open or closed", async () => {
    const env = await firstSynced("a picked folder");
    await env.recents();
    env.at.now += HOUR;
    env.fake.outside.put("Apple.md", bytes("a, by another app"));
    await env.vault.checkOutside();
    expect((await env.recents())[0]).toBe("Apple");
    await env.restart();
    env.fake.outside.put("Work/Cheese.md", bytes("c, by another app"));
    expect((await env.recents()).slice(0, 2)).toEqual(["Cheese", "Apple"]);
  });

  it("is not moved by a file written again with the same words, or renamed", async () => {
    const env = await firstSynced("a picked folder");
    await env.recents();
    env.at.now += HOUR;
    env.fake.outside.put("Apple.md", bytes("a"));
    env.fake.outside.rename("Work/Cheese.md", "Brie.md");
    await env.vault.checkOutside();
    expect(await env.recents()).toEqual(["Bread", "Apple", "Brie"]);
    await env.restart();
    expect(await env.recents()).toEqual(["Bread", "Apple", "Brie"]);
  });
});

/**
 * Another app writes a note again at its old size and modified time: a sync
 * tool that restores times, or an edit within one tick of a coarse clock.
 */
describe("a file changed under the stamp it was read at", () => {
  const read = async (env: Awaited<ReturnType<typeof firstSynced>>) => {
    const notes = await env.notes();
    const apple = Object.values(notes).find((n) => n.title === "Apple");
    return {
      text: apple?.content.blocks.map((b) => b.text).join(),
      recents: recentlyEdited(notes, {}).map((id) => notes[id].title),
    };
  };
  const quiet = { quiet: true };

  it("just after its download: a restart shows the new words, and when they came", async () => {
    const env = await firstSynced("a picked folder");
    await env.recents();
    env.fake.outside.put("Apple.md", bytes("z"), quiet);
    await env.restart();
    expect(await read(env)).toEqual({ text: "z", recents: ["Apple", "Bread", "Cheese"] });
  });

  it("just after sync took Dropbox's time for a file already here", async () => {
    const env = await firstSynced("a picked folder");
    await env.restart();
    await env.recents();
    // Another app puts the same words back as a new file, then others in the same moment.
    env.fake.outside.remove("Apple.md");
    await env.recents();
    env.fake.outside.put("Apple.md", bytes("a"));
    await env.sync();
    env.fake.outside.put("Apple.md", bytes("z"), quiet);
    await env.restart();
    expect(await read(env)).toEqual({ text: "z", recents: ["Apple", "Bread", "Cheese"] });
  });

  it("where no modified time is told: the time of the old words is not the new ones'", async () => {
    const env = await firstSynced("a picked folder", { untimed: true });
    expect(await env.recents()).toEqual(["Bread", "Apple", "Cheese"]);
    env.fake.outside.put("Apple.md", bytes("z"), quiet);
    await env.restart();
    // Nothing says when: left out, as any note the app knows no time for.
    expect(await read(env)).toEqual({ text: "z", recents: ["Bread", "Cheese"] });
  });

  it("a note at rest is hashed at one start, not at every one", async () => {
    const env = await firstSynced("a picked folder");
    const hashed = async () => {
      await env.restart();
      const digest = vi.spyOn(crypto.subtle, "digest");
      await env.notes();
      const calls = digest.mock.calls.length;
      digest.mockRestore();
      return calls;
    };
    expect(await hashed()).toBeGreaterThan(0);
    expect(await hashed()).toBe(0);
  });
});

it("keeps every note's time when the notes move to a folder", async () => {
  const env = await firstSynced("the app's storage");
  await env.vault.api.writeNote(note("mine", "Mine", "written here"));
  const before = Object.values(await env.notes()).map((n) => [n.title, n.lastModified]);
  await env.vault.textsKept();
  env.at.now += HOUR;
  const folder = folderFiles(env.tree, env.priv, env.fake.plugin);
  await copyNotes(env.priv, "vault", folder);
  const moved = createPhoneVault(routedFiles(env.priv, folder, "vault"), { now: env.clock });
  const after = Object.values(await moved.api.readAllNotes()).map((n) => [n.title, n.lastModified]);
  expect(after).toEqual(before);
});
