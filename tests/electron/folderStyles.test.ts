/**
 * A folder's icon and colour, kept in `.boojy/folders.json` and following the
 * folder through everything the app does to it.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("electron", () => ({
  app: { getPath: vi.fn(() => "/tmp") },
  ipcMain: { handle: vi.fn() },
  dialog: {},
  shell: {},
  clipboard: {},
  nativeImage: {},
}));

const { createFolder, deleteFolderIfEmpty, duplicateFolder, renameFolder, styleFolder } =
  await import("../../electron/folders");
const { onFolderStylesChanged, readFolderStyles } = await import("../../electron/folderStyles");
const { setIndexDir } = await import("../../electron/noteFileManager.js");

let dir: string;
let indexDir: string;
const file = () => path.join(dir, ".boojy", "folders.json");
const mkdir = (rel: string) => fs.mkdirSync(path.join(dir, rel), { recursive: true });
const write = (text: string) => {
  mkdir(".boojy");
  fs.writeFileSync(file(), text);
};
const now = () => Object.fromEntries(readFolderStyles(dir));
const told = vi.fn();

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "boojy-folder-styles-"));
  indexDir = fs.mkdtempSync(path.join(os.tmpdir(), "boojy-index-"));
  setIndexDir(indexDir);
  told.mockClear();
  onFolderStylesChanged(told);
});
afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
  fs.rmSync(indexDir, { recursive: true, force: true });
});

it("the file comes with the first choice, beside the pins' and never touching it", () => {
  mkdir("Work");
  renameFolder(dir, "Work", "Jobs");
  expect(fs.existsSync(path.join(dir, ".boojy"))).toBe(false);
  mkdir(".boojy");
  fs.writeFileSync(path.join(dir, ".boojy", "pinned.json"), '{"pinned":["a.md"]}');

  styleFolder(dir, "Jobs", { colour: "blue" });
  styleFolder(dir, "Jobs", { icon: "star" });
  expect(JSON.parse(fs.readFileSync(file(), "utf-8"))).toEqual({
    version: 1,
    folders: { Jobs: { icon: "star", colour: "blue" } },
  });
  expect(told).toHaveBeenCalledTimes(2);
  styleFolder(dir, "Jobs", { icon: null, colour: null });
  expect(now()).toEqual({});
  expect(fs.readFileSync(path.join(dir, ".boojy", "pinned.json"), "utf-8")).toBe(
    '{"pinned":["a.md"]}',
  );
});

it("follows a rename, a move and a copy; a deleted folder's goes, and a new one starts plain", () => {
  mkdir("Work/Deep");
  mkdir("Archive");
  styleFolder(dir, "Work", { icon: "star" });
  styleFolder(dir, "Work/Deep", { colour: "red" });

  renameFolder(dir, "Work", "Jobs");
  expect(now()).toEqual({ Jobs: { icon: "star" }, "Jobs/Deep": { colour: "red" } });
  renameFolder(dir, "Jobs", "Archive/Jobs");
  expect(now()).toEqual({
    "Archive/Jobs": { icon: "star" },
    "Archive/Jobs/Deep": { colour: "red" },
  });
  duplicateFolder(dir, "Archive/Jobs");
  expect(now()).toMatchObject({ "Archive/Jobs (copy)": { icon: "star" } });

  // Kept on disk for a file that is not a note, it keeps its icon.
  fs.writeFileSync(path.join(dir, "Archive", "Jobs", "scan.pdf"), "x");
  expect(deleteFolderIfEmpty(dir, "Archive/Jobs").removed).toBe(false);
  expect(now()).toHaveProperty(["Archive/Jobs"]);
  expect(deleteFolderIfEmpty(dir, "Archive/Jobs (copy)").removed).toBe(true);
  expect(now()).not.toHaveProperty(["Archive/Jobs (copy)"]);

  // Gone outside the app: what it had waits, but is no new folder's.
  fs.rmSync(path.join(dir, "Archive", "Jobs"), { recursive: true });
  expect(now()).toHaveProperty(["Archive/Jobs"]);
  createFolder(dir, "Archive/Jobs");
  expect(now()).toEqual({});
});

it("a malformed file is plain folders, left as it is until a choice is made", () => {
  mkdir("Work");
  write("{ not json");
  expect(now()).toEqual({});
  renameFolder(dir, "Work", "Jobs");
  expect(fs.readFileSync(file(), "utf-8")).toBe("{ not json");
  styleFolder(dir, "Jobs", { icon: "star" });
  expect(now()).toEqual({ Jobs: { icon: "star" } });
});

it("another device's choice made since is not written over, nor one this version doesn't know", () => {
  mkdir("Work");
  write('{"version":1,"folders":{"Home":{"icon":"from-the-future"}}}');
  styleFolder(dir, "Work", { colour: "pink" });
  expect(now()).toEqual({ Home: { icon: "from-the-future" }, Work: { colour: "pink" } });
});

it("takes only a folder that is there, inside the vault, and only what the picker offers", () => {
  mkdir("Work");
  styleFolder(dir, "../Work", { icon: "star" });
  styleFolder(dir, "Missing", { icon: "star" });
  styleFolder(dir, "Work", { icon: "nonsense", colour: 4 as unknown as string });
  styleFolder(dir, "Work", null as unknown as { icon: string });
  expect(fs.existsSync(file())).toBe(false);
});

it("a rename never fails over the icon", () => {
  mkdir("Work");
  styleFolder(dir, "Work", { icon: "star" });
  const text = fs.readFileSync(file(), "utf-8");
  const said = vi.spyOn(console, "error").mockImplementation(() => {});
  const real = fs.renameSync;
  // Every write lands by a rename: this one file's cannot.
  const rename = vi.spyOn(fs, "renameSync").mockImplementation((from, to) => {
    if (String(to) === file()) throw new Error("no room");
    real(from, to);
  });
  try {
    expect(renameFolder(dir, "Work", "Jobs")).toEqual({ path: "Jobs" });
    expect(said).toHaveBeenCalled();
  } finally {
    rename.mockRestore();
    said.mockRestore();
  }
  expect(fs.readFileSync(file(), "utf-8")).toBe(text);
});
