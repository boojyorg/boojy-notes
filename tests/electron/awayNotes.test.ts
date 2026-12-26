/**
 * A note deleted outside while the app was closed is in Recently Deleted after
 * the next start, with the last text the app saw in it; a note that only looks
 * deleted (renamed, moved, offloaded, a folder unmounted or still filling,
 * another storage location's) never is.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("electron", () => ({
  app: { getPath: vi.fn(() => "/tmp") },
  ipcMain: { handle: vi.fn() },
  dialog: {},
  shell: {},
  clipboard: {},
  nativeImage: {},
}));

const history = await import("../../electron/history");
const { QUIET_MS } = await import("../../electron/awayNotes");
const { getIdIndex, keepSeen, parseNoteFile, readAllNotes, setIndexDir } = await import(
  "../../electron/noteFileManager.js"
);

let root: string;
let vault: string;
const dirs: string[] = [];
const temp = (name: string) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), name));
  dirs.push(dir);
  return dir;
};
const put = (rel: string, text: string, dir = vault) => {
  fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
  fs.writeFileSync(path.join(dir, rel), text);
};
const move = (from: string, to: string) => {
  fs.mkdirSync(path.dirname(path.join(vault, to)), { recursive: true });
  fs.renameSync(path.join(vault, from), path.join(vault, to));
};
const drop = (rel: string) => fs.rmSync(path.join(vault, rel));
const quiet = () => vi.advanceTimersByTime(QUIET_MS + 10);
const bin = () =>
  history
    .listDeleted()
    .map(({ id, path: rel }) => [rel, history.deletedText(id)?.text])
    .sort();
const idOf = (rel: string) =>
  Object.entries(getIdIndex()).find(([, p]) => p === path.join(...rel.split("/")))?.[0];

/** The app runs over `dir`, long enough to settle, then `quit`. */
const start = (dir = vault) => readAllNotes(dir);
const quit = () => {
  keepSeen();
  // Another location's read: what the next start of this one finds is a first read.
  readAllNotes(temp("boojy-away-other-"));
};

beforeEach(() => {
  vi.useFakeTimers();
  root = temp("boojy-away-history-");
  vault = temp("boojy-away-vault-");
  history.setHistoryRoot(root);
  setIndexDir(temp("boojy-away-index-"));
  put("Stays.md", "Stays.\n");
  put("Gone.md", "Written on the phone.\nNever edited here.\n");
  start();
  quiet();
});

afterEach(() => {
  vi.useRealTimers();
  history.setHistoryRoot(null);
  setIndexDir(null);
  delete process.env.BOOJY_TEST_OFFLOADED;
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe("deleted while the app was closed", () => {
  it("is in Recently Deleted with the last text seen, though never edited here", () => {
    quit();
    drop("Gone.md");
    start();
    quiet();
    expect(bin()).toEqual([["Gone.md", "Written on the phone.\nNever edited here.\n"]]);
  });

  it("keeps the newest text seen, not the last one edited here", () => {
    const id = idOf("Gone.md") as string;
    history.recordWrite(id, "Edited here.\n");
    put("Gone.md", "Edited here.\n");
    history.endSession(id);
    put("Gone.md", "Then on the phone.\n");
    parseNoteFile(path.join(vault, "Gone.md"), vault); // the watcher's read
    quit();
    drop("Gone.md");
    start();
    quiet();
    expect(bin()).toEqual([["Gone.md", "Then on the phone.\n"]]);
  });

  it("lists every note of a large prune, and each only once over later starts", () => {
    for (let i = 0; i < 30; i++) put(`Old/${i}.md`, `Old note ${i}\n`);
    quit();
    start();
    quiet();
    quit();
    fs.rmSync(path.join(vault, "Old"), { recursive: true });
    for (let i = 0; i < 2; i++) {
      start();
      quiet();
      expect(bin()).toHaveLength(30);
      quit();
    }
  });

  it("is found at the start after, when the app closed again too soon", () => {
    quit();
    drop("Gone.md");
    start();
    quit();
    expect(bin()).toEqual([]);
    start();
    quiet();
    expect(bin().map(([rel]) => rel)).toEqual(["Gone.md"]);
  });

  it("is not listed when its history is off, nor again after it was deleted for good", () => {
    history.setOff(idOf("Gone.md") as string, true, false);
    quit();
    drop("Gone.md");
    start();
    quiet();
    expect(bin()).toEqual([]);
  });

  it("purged, stays purged", () => {
    quit();
    drop("Gone.md");
    start();
    quiet();
    history.purgeDeleted(history.listDeleted()[0].id);
    quit();
    start();
    quiet();
    expect(bin()).toEqual([]);
  });
});

describe("only looks deleted", () => {
  const nothing = () => {
    quiet();
    expect(bin()).toEqual([]);
  };

  it("renamed, or moved to another folder: the same note, by its text", () => {
    const id = idOf("Gone.md");
    quit();
    move("Gone.md", "Archive/Renamed.md");
    start();
    expect(idOf("Archive/Renamed.md")).toBe(id);
    nothing();
  });

  it("several notes with the same words, all moved", () => {
    for (const n of ["A", "B", "C"]) put(`${n}.md`, "");
    quit();
    start();
    quiet();
    const ids = ["A", "B", "C"].map((n) => idOf(`${n}.md`));
    quit();
    for (const n of ["A", "B", "C"]) move(`${n}.md`, `Archive/${n}.md`);
    start();
    expect(["A", "B", "C"].map((n) => idOf(`Archive/${n}.md`))).toEqual(ids);
    nothing();
  });

  it("moved and edited, or renamed and edited", () => {
    put("Two.md", "One line.\nAnother line.\nA third.\n");
    quit();
    start();
    quiet();
    quit();
    drop("Gone.md");
    put("Archive/Gone.md", "Other words altogether.\n");
    drop("Two.md");
    put("Second.md", "One line.\nAnother line.\nA third, edited.\nAnd more.\n");
    start();
    nothing();
  });

  it("in a folder that is missing, or empty as an unmounted one is", () => {
    quit();
    const away = `${vault}-away`;
    dirs.push(away);
    fs.renameSync(vault, away);
    start();
    nothing();
    quit();
    fs.mkdirSync(vault);
    start();
    nothing();
    quit();
    fs.rmdirSync(vault);
    fs.renameSync(away, vault);
    start();
    nothing();
  });

  it("in a folder a sync client is still filling: each file that comes is waited for", () => {
    for (let i = 0; i < 6; i++) put(`N${i}.md`, `Note ${i}\n`);
    quit();
    start();
    quiet();
    const ids = [0, 1, 2, 3, 4, 5].map((i) => idOf(`N${i}.md`));
    quit();
    for (let i = 0; i < 6; i++) drop(`N${i}.md`);
    start();
    for (let i = 0; i < 6; i++) {
      vi.advanceTimersByTime(QUIET_MS * 0.8);
      put(`N${i}.md`, `Note ${i}\n`);
      parseNoteFile(path.join(vault, `N${i}.md`), vault);
      expect(bin()).toEqual([]);
    }
    expect([0, 1, 2, 3, 4, 5].map((i) => idOf(`N${i}.md`))).toEqual(ids);
    nothing();
  });

  it("back after it was listed: the same note, out of Recently Deleted", () => {
    const id = idOf("Gone.md");
    quit();
    drop("Gone.md");
    start();
    quiet();
    expect(bin()).toHaveLength(1);
    put("Gone.md", "Written on the phone.\nNever edited here.\n");
    parseNoteFile(path.join(vault, "Gone.md"), vault);
    expect(idOf("Gone.md")).toBe(id);
    expect(bin()).toEqual([]);
  });

  it("another note taking its name later leaves it in Recently Deleted", () => {
    quit();
    drop("Gone.md");
    start();
    quiet();
    put("Gone.md", "A new note of the same name.\n");
    parseNoteFile(path.join(vault, "Gone.md"), vault);
    expect(bin()).toHaveLength(1);
  });

  it("offloaded, or perhaps moved to a file that is offloaded and can't be compared", () => {
    const list = path.join(root, "offloaded.txt");
    process.env.BOOJY_TEST_OFFLOADED = list;
    fs.writeFileSync(list, path.join(vault, "Gone.md"));
    quit();
    start();
    nothing();
    quit();
    move("Gone.md", "Archive/Else.md");
    fs.writeFileSync(list, path.join(vault, "Archive/Else.md"));
    start();
    nothing();
  });

  it("in another storage location, switched to and back", () => {
    const other = temp("boojy-away-second-");
    put("Second.md", "Second.\n", other);
    start(other);
    nothing();
    start();
    nothing();
    start(other);
    nothing();
  });
});
