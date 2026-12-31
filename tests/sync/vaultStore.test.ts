import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { canHold, createVaultStore } from "../../electron/sync/vaultStore";
import { contentHash } from "../../src/sync/contentHash";
import { syncPass } from "../../src/sync/engine";
import { LocalFileBlockedError } from "../../src/sync/types";
import { memoryFiles } from "../phone/memoryFiles";
import { FakeDropbox, text } from "./fakes";

let root: string;
let vaultDir: string;
let trashed: string[];
let state: ReturnType<typeof memoryFiles>;
const file = (rel: string) => path.join(vaultDir, rel);
const put = (rel: string, body: string) => {
  fs.mkdirSync(path.dirname(file(rel)), { recursive: true });
  fs.writeFileSync(file(rel), body);
};
const read = (rel: string) => fs.readFileSync(file(rel), "utf8");
const make = (onVaultFile = (_: string) => {}) =>
  createVaultStore({
    notesDir: vaultDir,
    state,
    trash: async (p) => {
      trashed.push(path.basename(p));
      fs.renameSync(p, path.join(root, "Trash", path.basename(p)));
    },
    onVaultFile,
  });

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "boojy-store-"));
  vaultDir = path.join(root, "vault");
  fs.mkdirSync(vaultDir);
  fs.mkdirSync(path.join(root, "Trash"));
  trashed = [];
  state = memoryFiles();
});
afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(root, { recursive: true, force: true });
});

describe("the desktop's files, as sync sees them", () => {
  it("lists notes, attachments, folders and the app's own files, and no hidden or system ones", async () => {
    put("A.md", "a");
    put("Work/attachments/x.png", "x");
    put(".boojy/pinned.json", "[]");
    put(".obsidian/app.json", "{}");
    put("Work/desktop.ini", "");
    put(".~A.md.tmp", "");
    fs.mkdirSync(file("Empty"));
    const { files, folders } = await make().store.list();
    expect(files.sort()).toEqual([".boojy/pinned.json", "A.md", "Work/attachments/x.png"]);
    expect(folders.sort()).toEqual(["Empty", "Work", "Work/attachments"]);
  });

  it("never reads a vault that is gone as an empty one, and never makes it again", async () => {
    fs.rmSync(vaultDir, { recursive: true });
    const { store } = make();
    await expect(store.list()).rejects.toThrow();
    await expect(store.writeIfUnchanged("A.md", text("a"), null)).rejects.toThrow();
    expect(fs.existsSync(vaultDir)).toBe(false);
  });

  it("writes only over what the pass saw, with the time the edit was made", async () => {
    put("A.md", "old");
    const { store } = make();
    const old = await contentHash(text("old"));
    expect(await store.writeIfUnchanged("A.md", text("new"), "another hash")).toBe(false);
    expect(await store.writeIfUnchanged("A.md", text("new"), null)).toBe(false);
    expect(read("A.md")).toBe("old");
    const at = Date.parse("2026-01-02T03:04:05Z");
    expect(await store.writeIfUnchanged("A.md", text("new"), old, at)).toBe(true);
    expect(read("A.md")).toBe("new");
    expect(fs.statSync(file("A.md")).mtimeMs).toBe(at);
    expect(await store.editedAt?.("A.md", text("new"))).toBe(at);
  });

  it("gives way to a save that lands while the download is being written", async () => {
    put("A.md", "old");
    const { store } = make();
    const fsync = fs.fsyncSync;
    vi.spyOn(fs, "fsyncSync").mockImplementationOnce((fd) => {
      fsync(fd);
      put("A.md", "typed just now");
    });
    const ok = await store.writeIfUnchanged("A.md", text("theirs"), await contentHash(text("old")));
    expect(ok).toBe(false);
    expect(read("A.md")).toBe("typed just now");
    expect(fs.readdirSync(vaultDir)).toEqual(["A.md"]);
  });

  it("moves a removed file to the Trash, and only as it was last seen", async () => {
    put("A.md", "a");
    const { store } = make();
    expect(await store.removeIfUnchanged("A.md", await contentHash(text("b")))).toBe(false);
    expect(trashed).toEqual([]);
    expect(await store.removeIfUnchanged("A.md", await contentHash(text("a")))).toBe(true);
    expect(trashed).toEqual(["A.md"]);
  });

  it("renames capitals alone, and never over another file", async () => {
    put("note.md", "a");
    put("Other.md", "b");
    const { store } = make();
    await store.rename("note.md", "Note.md");
    expect(fs.readdirSync(vaultDir).sort()).toEqual(["Note.md", "Other.md"]);
    await expect(store.rename("Note.md", "Other.md")).rejects.toThrow("already exists");
    expect(read("Other.md")).toBe("b");
  });

  it("reads a file at rest once, over restarts too, and a changed one again", async () => {
    put("A.md", "a");
    fs.utimesSync(file("A.md"), 1000, 1000);
    const first = make();
    await first.store.list();
    const hash = await first.store.hash?.("A.md");
    await first.store.saveRecord("{}");
    const reads = vi.spyOn(fs.promises, "readFile");
    const again = make();
    await again.store.list();
    expect(await again.store.hash?.("A.md")).toBe(hash);
    expect(reads).not.toHaveBeenCalled();
    put("A.md", "b");
    expect(await again.store.hash?.("A.md")).toBe(await contentHash(text("b")));
  });

  it("says when a file is there but can't be read", async () => {
    put("A.md", "a");
    vi.spyOn(fs.promises, "readFile").mockRejectedValueOnce(
      Object.assign(new Error("locked"), { code: "EBUSY" }),
    );
    await expect(make().store.hash?.("A.md")).rejects.toBeInstanceOf(LocalFileBlockedError);
  });

  it("removes a folder only once nothing but the system's files is in it", async () => {
    put("Work/A.md", "a");
    put("Work/.DS_Store", "");
    const { store } = make();
    await store.removeFolderIfEmpty("Work");
    expect(fs.existsSync(file("Work/A.md"))).toBe(true);
    fs.rmSync(file("Work/A.md"));
    await store.removeFolderIfEmpty("Work");
    expect(fs.existsSync(file("Work"))).toBe(false);
  });

  it("knows its own work, tells of the pins, and keeps what was restored", async () => {
    const told: string[] = [];
    const vault = make((rel) => told.push(rel));
    await vault.store.writeIfUnchanged("A.md", text("a"), null);
    await vault.store.writeIfUnchanged(".boojy/pinned.json", text("[]"), null);
    expect(told).toEqual([".boojy/pinned.json"]);
    expect(vault.knows(file("A.md"))).toBe(true);
    put("A.md", "edited");
    expect(vault.knows(file("A.md"))).toBe(false);
    await vault.noteRestored("B.md");
    expect(await vault.store.restored()).toEqual(["B.md"]);
    await vault.store.forgetRestored(["B.md"]);
    expect(await vault.store.restored()).toEqual([]);
  });
});

describe("a pass between the desktop's files and Dropbox", () => {
  it("brings, sends, moves and removes, keeping a note's file its own", async () => {
    put("Mine.md", "mine");
    const dropbox = new FakeDropbox();
    await dropbox.macWrite("Theirs.md", "theirs");
    const { store } = make();
    const pass = () => syncPass({ local: store, remote: dropbox, device: "Mac" });
    await pass();
    expect(read("Theirs.md")).toBe("theirs");
    expect(dropbox.read("Mine.md")).toBe("mine");
    const { ino } = fs.statSync(file("Mine.md"));
    dropbox.macMove("Mine.md", "Work/Moved.md");
    await pass();
    expect(fs.statSync(file("Work/Moved.md")).ino).toBe(ino);
    dropbox.macDelete("Work/Moved.md");
    await pass();
    expect(trashed).toEqual(["Moved.md"]);
    // Nothing is left to do: the two sides agree.
    dropbox.calls = [];
    expect(await pass()).toMatchObject({ again: false, attention: [] });
    expect(dropbox.calls).toEqual(["listContinue"]);
  });

  it("keeps both when a note changed here and there", async () => {
    put("A.md", "start");
    const dropbox = new FakeDropbox();
    const { store } = make();
    const pass = () => syncPass({ local: store, remote: dropbox, device: "Mac" });
    await pass();
    put("A.md", "here");
    await dropbox.macWrite("A.md", "there");
    await pass();
    expect(read("A.md")).toBe("there");
    expect(read("A (Mac version).md")).toBe("here");
    expect(dropbox.paths()).toEqual(["A (Mac version).md", "A.md"]);
  });
});

describe("names", () => {
  it("knows what Windows can't call a file", () => {
    const win = (name: string) => canHold(name, "win32");
    for (const bad of ["What?.md", "a:b.md", "Con.md", "aux", "Work./A.md", "Work /A.md", 'a"b'])
      expect(win(bad), bad).toBe(false);
    for (const good of ["What.md", "Café.md", "Console.md", "Work/A.b.md"])
      expect(win(good), good).toBe(true);
    expect(canHold("What?.md", "darwin")).toBe(true);
    expect(canHold(`${"é".repeat(200)}.md`, "darwin")).toBe(false);
  });
});
