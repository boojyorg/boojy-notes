import { describe, expect, it } from "vitest";
import { FolderLost, folderFiles } from "../../src/phone/folderFiles";
import { JOURNAL } from "../../src/phone/journal";
import { createPhoneVault } from "../../src/phone/phoneVault";
import { routedFiles } from "../../src/phone/routedFiles";
import { syncPass } from "../../src/sync/engine";
import type { Note } from "../../src/types/notes";
import { markdownToBlocks } from "../../src/utils/markdown";
import { FakeDropbox, str } from "../sync/fakes";
import { fakeFolderAccess } from "./folderMemory";
import { memoryFiles } from "./memoryFiles";

/**
 * A picked folder whose provider empties a file, writes part of it and fails,
 * under the real vault and the real engine while the app stays open. Half a
 * file is never an edit, and a file the app broke is never a deletion.
 */
const OLD = "the old text, all of it\n";
const NEW = "the new text, every word of it, whole\n";
const NEWER = "newer still, typed after the failure\n";

function phone() {
  const priv = memoryFiles();
  const fake = fakeFolderAccess({ priv });
  const dropbox = new FakeDropbox();
  /** `cut`: a write leaves half; `gone`: it leaves no file. `stuck`: nothing can be removed. */
  const provider = { fails: null as null | "cut" | "gone", stuck: false, writes: 0 };
  const { write, remove } = fake.plugin;
  const pathOf = async (id: string) =>
    (await fake.plugin.walk({ tree: "tree", id: "root" })).entries.find((e) => e.id === id)
      ?.path as string;
  fake.plugin.write = async (o) => {
    provider.writes++;
    if (!provider.fails) return write(o);
    const path = await pathOf(o.id);
    const whole = (priv.store.get(o.from) as Uint8Array).slice(o.skip);
    if (provider.fails === "gone") fake.outside.remove(path);
    else fake.outside.put(path, whole.slice(0, Math.floor(whole.length / 2)));
    throw new Error("the provider failed");
  };
  fake.plugin.remove = async (o) => {
    if (provider.stuck) throw new Error("the provider failed");
    return remove(o);
  };
  const start = () => {
    const folder = folderFiles({ tree: "tree", root: "root" }, priv, fake.plugin);
    const files = routedFiles(priv, folder, "vault");
    return { files, vault: createPhoneVault(files) };
  };
  const { files, vault } = start();
  const pass = async (on = vault) => {
    for (let i = 0; i < 6; i++)
      if (!(await syncPass({ local: on.store, remote: dropbox })).again) return;
    throw new Error("sync never settled");
  };
  /** Passes as the runner makes them: one that fails is tried again later. */
  const passes = async () => {
    for (let i = 0; i < 3; i++) await pass().catch(() => {});
  };
  const remote = () =>
    Object.fromEntries([...dropbox.files.values()].map((f) => [f.path, str(f.bytes)]));
  const inFolder = () =>
    Object.fromEntries(
      [...fake.snapshot()]
        .filter(([, v]) => v !== "dir")
        .map(([p, v]) => [p, str(v as Uint8Array)]),
    );
  const journalled = () => [...priv.store.keys()].filter((p) => p.startsWith(`${JOURNAL}/`));
  const restart = async () => {
    const next = start();
    await next.files.recover("vault");
    return next.vault;
  };
  const save = (id: string, title: string, text: string) =>
    vault.api.writeNote({
      id,
      title,
      folder: null,
      content: { title, blocks: markdownToBlocks(text) },
    } as Note);
  /** A note both sides hold, open in the editor. */
  const synced = async () => {
    await dropbox.macWrite("Note.md", OLD);
    await pass();
    const [note] = Object.values(await vault.api.readAllNotes());
    return note.id;
  };
  return {
    ...{ priv, fake, dropbox, provider, files, vault, pass, passes },
    ...{ remote, inFolder, journalled, restart, save, synced },
  };
}

describe("an overwrite the folder cuts short, while the app stays open", () => {
  it.each(["cut", "gone"] as const)(
    "is never sent half or as a deletion, and is made whole by a later pass (%s)",
    async (fails) => {
      const p = phone();
      const id = await p.synced();
      p.provider.fails = fails;
      await expect(p.save(id, "Note", NEW)).rejects.toThrow();
      expect(p.inFolder()["Note.md"]).not.toBe(NEW);
      await p.passes();
      expect([OLD, NEW]).toContain(p.remote()["Note.md"]);
      expect(Object.keys(p.remote())).toEqual(["Note.md"]);
      p.provider.fails = null;
      await p.pass();
      expect(p.inFolder()).toEqual({ "Note.md": NEW });
      expect(p.remote()).toEqual({ "Note.md": NEW });
      expect(p.journalled()).toEqual([]);
    },
  );

  it("of a version from Dropbox never goes back half, nor makes a conflicted copy", async () => {
    const p = phone();
    await p.synced();
    await p.dropbox.macWrite("Note.md", NEW);
    p.provider.fails = "cut";
    await p.passes();
    expect(p.remote()).toEqual({ "Note.md": NEW });
    p.provider.fails = null;
    await p.pass();
    expect(p.inFolder()).toEqual({ "Note.md": NEW });
    expect(p.remote()).toEqual({ "Note.md": NEW });
  });

  it("is saved over by the editor's next save, which is not taken for a clash", async () => {
    const p = phone();
    const id = await p.synced();
    p.provider.fails = "cut";
    await expect(p.save(id, "Note", NEW)).rejects.toThrow();
    await p.passes();
    p.provider.fails = null;
    expect(await p.save(id, "Note", NEWER)).toEqual({ title: "Note" });
    await p.pass();
    await p.pass(await p.restart());
    expect(p.inFolder()).toEqual({ "Note.md": NEWER });
    expect(p.remote()).toEqual({ "Note.md": NEWER });
  });

  it("takes its whole text along when the note is renamed, and into Recently Deleted", async () => {
    const p = phone();
    const id = await p.synced();
    // Another note, or sync asks before it empties Dropbox.
    await p.dropbox.macWrite("Else.md", OLD);
    await p.pass();
    p.provider.fails = "cut";
    await expect(p.save(id, "Note", NEW)).rejects.toThrow();
    await expect(p.save(id, "Renamed", NEW)).rejects.toThrow();
    p.provider.fails = null;
    expect(await p.save(id, "Renamed", NEW)).toEqual({ title: "Renamed" });
    await p.pass();
    expect(p.remote()).toEqual({ "Else.md": OLD, "Renamed.md": NEW });

    p.provider.fails = "cut";
    await expect(p.save(id, "Renamed", NEWER)).rejects.toThrow();
    await p.vault.api.trashNote(id);
    p.provider.fails = null;
    expect(await p.vault.api.readDeletedNote?.(id)).toBe(NEWER);
    await p.pass(await p.restart());
    expect(p.inFolder()).toEqual({ "Else.md": OLD });
    expect(p.remote()).toEqual({ "Else.md": OLD });
  });

  it("is made whole in a folder with capitals, by the next look at the folder", async () => {
    const p = phone();
    await p.files.write("vault/My Trips/Rome.md", new TextEncoder().encode(OLD));
    p.provider.fails = "cut";
    const next = new TextEncoder().encode(NEW);
    await expect(p.files.write("vault/My Trips/Rome.md", next)).rejects.toThrow();
    expect(str(await p.files.read("vault/My Trips/Rome.md"))).toBe(NEW);
    p.provider.fails = null;
    await p.files.walk?.("vault");
    expect(p.inFolder()).toEqual({ "My Trips/Rome.md": NEW });
    expect(p.journalled()).toEqual([]);
  });

  it("that lost the file, still puts its whole text in Recently Deleted", async () => {
    const p = phone();
    const id = await p.synced();
    p.provider.fails = "gone";
    await expect(p.save(id, "Note", NEW)).rejects.toThrow();
    await p.passes();
    expect(await p.vault.api.trashNote(id)).toEqual({ trashed: true });
    expect(await p.vault.api.readDeletedNote?.(id)).toBe(NEW);
    expect(p.journalled()).toEqual([]);
  });

  it("does not make a lost folder look like its files", async () => {
    const p = phone();
    const id = await p.synced();
    p.provider.fails = "cut";
    await expect(p.save(id, "Note", NEW)).rejects.toThrow();
    p.fake.outside.lose();
    await expect(p.vault.store.list()).rejects.toThrow(FolderLost);
  });
});

describe("a new file the folder cuts short, while the app stays open", () => {
  it.each([false, true])(
    "is never sent half, and is saved once (half left there: %s)",
    async (stuck) => {
      const p = phone();
      await p.synced();
      Object.assign(p.provider, { fails: "cut", stuck });
      await expect(p.save("n2", "Fresh", NEW)).rejects.toThrow();
      await p.passes();
      expect(p.remote()).toEqual({ "Note.md": OLD });
      expect(await p.files.exists("vault/Fresh.md")).toBe(false);
      Object.assign(p.provider, { fails: null, stuck: false });
      expect(await p.save("n2", "Fresh", NEWER)).toEqual({ title: "Fresh" });
      await p.pass();
      expect(p.inFolder()).toEqual({ "Note.md": OLD, "Fresh.md": NEWER });
      expect(p.remote()).toEqual({ "Note.md": OLD, "Fresh.md": NEWER });
      expect(p.journalled()).toEqual([]);
    },
  );

  it("from Dropbox is downloaded again, never deleted there", async () => {
    const p = phone();
    await p.synced();
    await p.dropbox.macWrite("Fresh.md", NEW);
    Object.assign(p.provider, { fails: "cut", stuck: true });
    await p.passes();
    expect(p.remote()).toEqual({ "Note.md": OLD, "Fresh.md": NEW });
    Object.assign(p.provider, { fails: null, stuck: false });
    await p.pass();
    expect(p.inFolder()).toEqual({ "Note.md": OLD, "Fresh.md": NEW });
    expect(p.remote()).toEqual({ "Note.md": OLD, "Fresh.md": NEW });
  });

  it("given up while its half still cannot be removed, saves the other and stays unseen", async () => {
    const p = phone();
    Object.assign(p.provider, { fails: "cut", stuck: true });
    await expect(p.save("n2", "Fresh", NEW)).rejects.toThrow();
    p.provider.fails = null;
    expect(await p.save("n2", "Other", NEW)).toEqual({ title: "Other" });
    await p.pass();
    expect(p.remote()).toEqual({ "Other.md": NEW });
  });

  it("given up for another name, takes its half with it", async () => {
    const p = phone();
    Object.assign(p.provider, { fails: "cut", stuck: true });
    await expect(p.save("n2", "Fresh", NEW)).rejects.toThrow();
    Object.assign(p.provider, { fails: null, stuck: false });
    await p.save("n2", "Other", NEW);
    await p.pass(await p.restart());
    expect(p.inFolder()).toEqual({ "Other.md": NEW });
    expect(p.remote()).toEqual({ "Other.md": NEW });
  });
});

describe("a journal entry that cannot be read", () => {
  it.each([
    ["with no end to its first line", '{"op":"write","path":"Note.md"}'],
    ["with nothing in it", ""],
  ])("%s is refused before any file is touched", async (_, entry) => {
    const p = phone();
    await p.synced();
    await p.priv.write(`${JOURNAL}/m-0`, new TextEncoder().encode(entry));
    p.provider.writes = 0;
    await expect(p.restart()).rejects.toThrow(/first line/);
    expect(p.provider.writes).toBe(0);
    expect(p.inFolder()).toEqual({ "Note.md": OLD });
    expect(p.journalled()).toHaveLength(1);
  });
});
