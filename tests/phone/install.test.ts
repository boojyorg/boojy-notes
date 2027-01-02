/** @vitest-environment jsdom */
import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

/** The app's private storage as a start finds it: `state/`'s files, and the storage choice. */
const disk = vi.hoisted(() => ({
  state: [] as string[],
  choice: null as string | null,
  /** What a move under way adds to the choice's file. */
  under: {} as Record<string, unknown>,
  written: [] as [string, string][],
  /** Every file a start removed, and every write and removal in the order made. */
  removed: [] as string[],
  order: [] as string[],
  /** Any other file a start reads: the list of storage locations, another location's choice. */
  files: {} as Record<string, string>,
  /** The directories `fileAddress` was asked for. */
  addressed: [] as string[],
  /** Every file a start read, in order. */
  reads: [] as string[],
}));
vi.mock("../../src/phone/files", () => ({
  capacitorFiles: () => ({
    recover: async () => {},
    read: async (path: string) =>
      disk.reads.push(path) && path === "state/storage.json" && disk.choice
        ? new TextEncoder().encode(JSON.stringify({ kind: disk.choice, ...disk.under }))
        : path in disk.files
          ? new TextEncoder().encode(disk.files[path])
          : null,
    list: async (dir: string) =>
      (dir === "state"
        ? disk.state
        : Object.keys(disk.files)
            .filter((path) => path.startsWith(`${dir}/`))
            .map((path) => path.slice(dir.length + 1))
      ).map((name) => ({ name, kind: "file", mtime: 0, size: 1 })),
    write: async (path: string, bytes: Uint8Array) => {
      disk.written.push([path, new TextDecoder().decode(bytes)]);
      disk.order.push(`write ${path}`);
    },
    exists: async (path: string) => path in disk.files,
    rename: async (from: string) => {
      disk.order.push(`rename ${from}`);
    },
    remove: async (path: string) => {
      disk.removed.push(path);
      disk.order.push(`remove ${path}`);
    },
    rmdir: async () => {},
  }),
  fileAddress: async (dir: string) => {
    disk.addressed.push(dir);
    return (rel: string) => `https://localhost/_capacitor_file_/${dir}/${rel}`;
  },
}));
const checkOutside = vi.hoisted(() => vi.fn(async () => {}));
/** Whether the vault's start took kept text for its notes. */
const vaultSays = vi.hoisted(() => ({
  believed: false,
  /** What the start did with typing the last one couldn't save. */
  putBack: { back: [] as string[], copies: [] as string[], left: 0 },
}));
/** The vault's own calls, for a test that has the app read its notes. */
const vaultApi = vi.hoisted(() => ({}) as Record<string, unknown>);
vi.mock("../../src/phone/phoneVault", async (original) => ({
  forgetSync: (await original<typeof import("../../src/phone/phoneVault")>()).forgetSync,
  VAULT: "vault",
  createPhoneVault: () => ({
    api: vaultApi,
    store: {},
    putBackUnsaved: async () => vaultSays.putBack,
    checkOutside,
    atRest: (work: () => Promise<unknown>) => work(),
    textsBelieved: () => vaultSays.believed,
  }),
}));
/** Android, or the page in a browser; and the app's coming to the front, as Android says it. */
const device = vi.hoisted(() => ({
  native: true,
  stateChange: null as ((state: { isActive: boolean }) => void) | null,
}));
vi.mock("@capacitor/core", async (original) => ({
  ...(await original<typeof import("@capacitor/core")>()),
  Capacitor: { isNativePlatform: () => device.native, convertFileSrc: (uri: string) => uri },
}));
vi.mock("@capacitor/app", () => ({
  App: {
    addListener: (_: string, cb: (state: { isActive: boolean }) => void) => {
      device.stateChange = cb;
    },
  },
}));
const start = vi.hoisted(() => vi.fn(async () => {}));
/** The Dropbox folders sync was told the other locations hold. */
const syncTaken = vi.hoisted(() => ({ ask: async () => [] as { folder: string }[] }));
vi.mock("../../src/phone/phoneSync", async (original) => ({
  ...(await original<typeof import("../../src/phone/phoneSync")>()),
  createPhoneSync: (_files: unknown, _store: unknown, opts: { taken: typeof syncTaken.ask }) => ({
    taken: (syncTaken.ask = opts.taken),
    start: () => start(),
    localChanged() {},
    status: { status: () => null, subscribe: () => () => {} },
  }),
}));
vi.mock("../../src/phone/commands", () => ({ onCommand: () => () => {} }));
const screens = vi.hoisted(() => ({
  askStorage: vi.fn(async () => ({
    folder: null as { tree: string; root: string } | null,
    dropbox: false,
  })),
  askFolderAgain: vi.fn(async () => ({ tree: "again", root: "primary:Documents/Again" })),
  showMoving: vi.fn(() => ({ progress() {}, close() {} })),
  sayNotMoved: vi.fn(async (_reason: string) => {}),
}));
const move = vi.hoisted(() => ({
  copyNotes: vi.fn(async () => {}),
  clearCopied: vi.fn(async () => {}),
}));
vi.mock("../../src/phone/moveToFolder", () => move);
const released = vi.hoisted(() => [] as string[]);
/** Android's folder screen: what it answers, and what the folder taken holds. */
const picker = vi.hoisted(() => ({
  answer: { picked: false } as { picked: boolean; tree?: string; root?: string; refused?: string },
  holds: [] as string[],
}));
vi.mock("../../src/phone/storageScreens", () => screens);
const reachable = vi.hoisted(() =>
  vi.fn(async () => null as { tree: string; root: string } | null),
);
/** Whether Android still reaches a folder the choice names: by default it does. */
const reached = vi.hoisted(() =>
  vi.fn(async (folder: { tree: string; root: string }) => folder as typeof folder | null),
);
vi.mock("../../src/phone/folderFiles", () => ({
  FolderAccess: {
    ensureDefault: async () => ({ made: true, initial: "initial" }),
    pick: async () => picker.answer,
    list: async () => ({ entries: picker.holds.map((name) => ({ name })) }),
    release: async ({ tree }: { tree: string }) => {
      released.push(tree);
    },
  },
  reachableFolder: reachable,
  folderReached: reached,
  folderFiles: () => ({ recover: async () => {} }),
  folderAddress: () => (rel: string) => rel,
  folderLabel: ({ root }: { root: string }) => root.slice(root.indexOf(":") + 1),
}));

import config from "../../capacitor.config";
import { installPhone } from "../../src/phone/install";

const COVER = "width=device-width, initial-scale=1.0, viewport-fit=cover";

/**
 * Capacitor reads `viewport-fit` once, as the page commits. The phone's start
 * once swapped `cover` for `contain`, so by timing the app was either under
 * Android's bars or inside them, the bars painted grey around a white note.
 * The app always draws under them (it keeps its own top clear).
 */
describe("the phone draws under Android's bars", () => {
  it("asks for it in the page and tells Capacitor before the page loads", () => {
    const html = fs.readFileSync(path.join(__dirname, "../../index.html"), "utf8");
    expect(html).toMatch(/<meta name="viewport"[^>]*viewport-fit=cover/);
    expect(config.plugins?.SystemBars?.initialViewportFitValueHint).toBe("cover");
  });

  it("keeps it through the phone's start", async () => {
    document.head.innerHTML = `<meta name="viewport" content="${COVER}">`;
    await installPhone();
    expect(document.querySelector('meta[name="viewport"]')?.getAttribute("content")).toBe(COVER);
  });
});

describe("the phone's start", () => {
  // It once stopped on "Sign in to Dropbox", and the app couldn't be used without it.
  it("opens the app with no Dropbox connected, and starts sync's worker", async () => {
    document.body.innerHTML = "";
    start.mockClear();
    await installPhone();
    expect(start).toHaveBeenCalledOnce();
    expect(document.body.textContent).not.toMatch(/Dropbox/);
  });
});

/**
 * Home drew before its notes were read: "No notes yet" stood for a moment
 * over a location that had some. They are read before the app renders, and
 * the app's first question is answered with that read.
 */
describe("the notes a start reads ahead", () => {
  type Listener = () => void;
  const boot = async () => {
    vi.resetModules();
    await (await import("../../src/phone/install")).installPhone();
    return (
      window as unknown as {
        boojyPhoneAPI: { readAllNotes(): Promise<unknown>; readFolders(): Promise<string[]> };
      }
    ).boojyPhoneAPI;
  };
  const reads = () => {
    let n = 0;
    const heard: Listener[] = [];
    Object.assign(vaultApi, {
      readAllNotes: vi.fn(async () => ({ read: ++n })),
      readFolders: vi.fn(async () => [`Folder ${n}`]),
      onFileChanged: (cb: Listener) => heard.push(cb),
    });
    return heard;
  };
  afterEach(() => {
    vi.useRealTimers();
    for (const key of Object.keys(vaultApi)) delete vaultApi[key];
  });

  it("reads them before the app renders, and answers the first ask with that read alone", async () => {
    reads();
    const api = await boot();
    expect(vaultApi.readAllNotes).toHaveBeenCalledOnce();
    expect(vaultApi.readFolders).toHaveBeenCalledOnce();
    expect(await api.readAllNotes()).toEqual({ read: 1 });
    expect(await api.readFolders()).toEqual(["Folder 1"]);
    expect(vaultApi.readAllNotes).toHaveBeenCalledOnce();
    // Any later ask is a fresh read.
    expect(await api.readAllNotes()).toEqual({ read: 2 });
    expect(await api.readFolders()).toEqual(["Folder 2"]);
  });

  // Sync is running by then: what it brings before the app listens is in no earlier read.
  it("reads afresh when a note changed before the app asked", async () => {
    const heard = reads();
    const api = await boot();
    for (const changed of heard) changed();
    expect(await api.readAllNotes()).toEqual({ read: 2 });
    expect(vaultApi.readFolders).toHaveBeenCalledOnce();
    expect(await api.readFolders()).toEqual(["Folder 2"]);
  });

  // A few hundred notes take longer to read than the app once waited: Home
  // drew its top row over an empty list, and the notes came after.
  it("holds the app's first frame for a read of a few hundred notes", async () => {
    vi.useFakeTimers();
    Object.assign(vaultApi, {
      readAllNotes: vi.fn(
        () => new Promise((done) => setTimeout(() => done({ whole: true }), 600)),
      ),
      readFolders: vi.fn(async () => []),
    });
    let started = false;
    const booting = boot().then((api) => {
      started = true;
      return api;
    });
    await vi.advanceTimersByTimeAsync(500);
    expect(started).toBe(false);
    await vi.advanceTimersByTimeAsync(100);
    expect(await (await booting).readAllNotes()).toEqual({ whole: true });
    expect(vaultApi.readAllNotes).toHaveBeenCalledOnce();
  });

  // A large vault takes seconds to read: the app shows meanwhile, and the notes follow.
  it("doesn't hold the app's first frame for a read that takes long", async () => {
    vi.useFakeTimers();
    let finish = (_notes: unknown) => {};
    Object.assign(vaultApi, {
      readAllNotes: vi.fn(() => new Promise((done) => (finish = done))),
      readFolders: vi.fn(async () => []),
    });
    let started = false;
    const booting = boot().then((api) => {
      started = true;
      return api;
    });
    await vi.advanceTimersByTimeAsync(999);
    expect(started).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    const api = await booting;
    const asked = api.readAllNotes();
    finish({ late: true });
    expect(await asked).toEqual({ late: true });
    expect(vaultApi.readAllNotes).toHaveBeenCalledOnce();
  });

  // A reload has no launch screen over it: the wait there is a blank page.
  it("waits less for the notes when the page was reloaded", async () => {
    vi.useFakeTimers();
    Object.defineProperty(performance, "getEntriesByType", {
      configurable: true,
      value: () => [{ type: "reload" }],
    });
    Object.assign(vaultApi, {
      readAllNotes: vi.fn(() => new Promise(() => {})),
      readFolders: vi.fn(async () => []),
    });
    let started = false;
    void boot().then(() => {
      started = true;
    });
    await vi.advanceTimersByTimeAsync(249);
    expect(started).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(started).toBe(true);
    delete (performance as { getEntriesByType?: unknown }).getEntriesByType;
  });

  // Switched from Settings, the app starts again on Settings: Home's notes are behind it.
  it("doesn't wait for the notes at all on a start that opens on Settings", async () => {
    Object.assign(vaultApi, { readAllNotes: vi.fn(() => new Promise(() => {})) });
    vi.resetModules();
    const { installPhone: install } = await import("../../src/phone/install");
    const began = performance.now();
    await install({ home: false });
    expect(performance.now() - began).toBeLessThan(150);
    expect(vaultApi.readAllNotes).toHaveBeenCalledOnce();
  });

  it("starts the app though the read failed, and fails for the app's own ask", async () => {
    Object.assign(vaultApi, {
      readAllNotes: vi.fn(async () => Promise.reject(new Error("unreadable"))),
    });
    const api = await boot();
    await expect(api.readAllNotes()).rejects.toThrow("unreadable");
  });
});

describe("where a start keeps the notes", () => {
  /** A start on Android, or of the page in a browser, where there is no folder to pick. */
  const startOf = async (native: boolean) => {
    vi.resetModules();
    device.native = native;
    device.stateChange = null;
    screens.askStorage.mockClear();
    screens.askFolderAgain.mockClear();
    reachable.mockClear();
    reached.mockClear();
    checkOutside.mockClear();
    disk.written.length = 0;
    disk.removed.length = 0;
    disk.order.length = 0;
    disk.addressed.length = 0;
    disk.reads.length = 0;
    await (await import("../../src/phone/install")).installPhone();
    device.native = true;
  };
  const fresh = () => Object.assign(disk, { state: [], choice: null, under: {}, files: {} });

  it("asks a fresh install once, and keeps the answer", async () => {
    fresh();
    await startOf(true);
    expect(screens.askStorage).toHaveBeenCalledOnce();
    expect(disk.written).toContainEqual(["state/storage.json", '{"kind":"app"}']);
  });

  it("keeps a folder picked at first launch as the choice", async () => {
    fresh();
    const picked = { tree: "t", root: "primary:Documents/Boojy Notes" };
    screens.askStorage.mockResolvedValueOnce({ folder: picked, dropbox: false });
    await startOf(true);
    expect(disk.written).toContainEqual([
      "state/storage.json",
      JSON.stringify({ kind: "folder", folder: picked }),
    ]);
  });

  it("starts with a connect, not on Settings, when that was chosen, with the storage kept first", async () => {
    fresh();
    screens.askStorage.mockResolvedValueOnce({ folder: null, dropbox: true });
    await startOf(true);
    expect(disk.written).toContainEqual(["state/storage.json", '{"kind":"app"}']);
    const { firstConnectPage, takeConnect } = await import("../../src/phone/startConnect");
    const { settingsPageToOpen } = await import("../../src/phone/reopenSettings");
    expect(firstConnectPage()).not.toBeNull();
    expect(settingsPageToOpen()).toBeNull();
    expect(takeConnect()).toBe("first-run");
    // The next start is an ordinary one, whatever became of the sign-in.
    Object.assign(disk, { choice: "app" });
    await startOf(true);
    const next = await import("../../src/phone/startConnect");
    expect(next.firstConnectPage()).toBeNull();
    expect(next.takeConnect()).toBeNull();
  });

  // Only the open location can connect, so one added for Dropbox is opened first.
  it("connects a location just added for Dropbox, once, and never another or a connected one", async () => {
    const { connectAfterRestart } = await import("../../src/phone/startConnect");
    const begun = async () => {
      await startOf(true);
      return (await import("../../src/phone/startConnect")).takeConnect();
    };
    Object.assign(disk, { state: ["ids.json"], choice: "app", under: {}, files: {} });
    connectAfterRestart("main");
    expect(await begun()).toBe("added");
    expect(await begun()).toBeNull();
    connectAfterRestart("another");
    expect(await begun()).toBeNull();
    disk.files = { "state/binding.json": JSON.stringify({ folder: "Work" }) };
    connectAfterRestart("main");
    expect(await begun()).toBeNull();
    disk.files = {};
  });

  // Their notes are in the app's storage: a welcome screen would be a question about notes they already have.
  it("never asks an install that already holds notes or a Dropbox connection", async () => {
    Object.assign(disk, { state: ["ids.json"], choice: null });
    await startOf(true);
    expect(screens.askStorage).not.toHaveBeenCalled();
    expect(disk.written).toEqual([]);
  });

  it("asks nothing, and Android nothing, in a browser", async () => {
    fresh();
    await startOf(false);
    expect(screens.askStorage).not.toHaveBeenCalled();
    expect(reachable).not.toHaveBeenCalled();
  });

  it("asks for the folder again when the chosen one is out of reach, and never falls back", async () => {
    Object.assign(disk, { state: ["ids.json"], choice: "folder" });
    reachable.mockResolvedValueOnce(null);
    await startOf(false);
    expect(screens.askFolderAgain).toHaveBeenCalledOnce();
    expect(screens.askStorage).not.toHaveBeenCalled();
    // The folder chosen again is the choice's from now on; it is never the app's storage.
    expect(disk.written).toEqual([
      [
        "state/storage.json",
        JSON.stringify({
          kind: "folder",
          folder: { tree: "again", root: "primary:Documents/Again" },
        }),
      ],
    ]);
  });

  // The record lists every note as synced here. Read against a folder that
  // is another, or the old one made again and empty, each would look deleted
  // on the phone, and the next pass would delete them all from Dropbox.
  it("forgets what sync knew before a folder chosen again is the choice, so the next pass merges", async () => {
    Object.assign(disk, {
      state: ["ids.json", "sync-record.json", "restored.json", "binding.json"],
      choice: "folder",
      under: { folder: { tree: "again", root: "primary:Documents/Again" } },
      files: { "state/sync-record.json": "{}", "state/restored.json": "[]" },
    });
    reached.mockResolvedValueOnce(null);
    await startOf(true);
    disk.files = {};
    expect(screens.askFolderAgain).toHaveBeenCalledOnce();
    // Even at the address it had: Android's folder screen can make a folder of the old name.
    expect(disk.removed).toEqual(["state/sync-record.json", "state/restored.json"]);
    expect(disk.written).toEqual([]);
  });

  it("forgets it before the new folder is written, never after", async () => {
    Object.assign(disk, {
      state: ["ids.json", "sync-record.json"],
      choice: "folder",
      under: { folder: { tree: "old", root: "primary:Documents/Old" } },
      files: { "state/sync-record.json": "{}" },
    });
    reached.mockResolvedValueOnce(null);
    await startOf(true);
    disk.files = {};
    expect(disk.order).toEqual(["remove state/sync-record.json", "write state/storage.json"]);
  });

  // The folder at that address can be another by the next start: the journal goes at the first sight of the loss.
  it("sets the lost folder's journal aside before it asks for a folder", async () => {
    Object.assign(disk, {
      state: ["ids.json"],
      choice: "folder",
      under: { folder: { tree: "again", root: "primary:Documents/Again" } },
      files: { "journal/a-0": "x" },
    });
    reached.mockResolvedValueOnce(null);
    screens.askFolderAgain.mockImplementationOnce(async () => {
      disk.order.push("asked");
      return { tree: "again", root: "primary:Documents/Again" };
    });
    await startOf(true);
    disk.files = {};
    expect(disk.order).toEqual(["rename journal", "asked"]);
  });

  it("keeps what sync knew at a start that reaches the folder", async () => {
    Object.assign(disk, {
      state: ["ids.json", "sync-record.json"],
      choice: "folder",
      under: { folder: { tree: "t", root: "primary:Documents/Notes" } },
      files: { "state/sync-record.json": "{}" },
    });
    await startOf(true);
    disk.files = {};
    expect(disk.removed).toEqual([]);
  });

  describe("with more than one storage location", () => {
    const T1 = { tree: "t1", root: "primary:Documents/Personal" };
    const T2 = { tree: "t2", root: "primary:Documents/Work" };
    const listed = (open: string) =>
      JSON.stringify({ open, list: [{ id: "main" }, { id: "work", name: "Work" }] });
    const WORK = "locations/work/state/storage.json";
    afterEach(() => {
      disk.files = {};
    });

    it("builds the app for the open one: its own choice, its own vault, the first's untouched", async () => {
      Object.assign(disk, {
        state: ["ids.json"],
        choice: "app",
        under: {},
        files: { "state/locations.json": listed("work"), [WORK]: '{"kind":"app"}' },
      });
      await startOf(true);
      expect(screens.askStorage).not.toHaveBeenCalled();
      expect(disk.addressed).toEqual(["locations/work/vault"]);
      expect(disk.written).toEqual([]);
    });

    it("asks a new location where to keep its notes, and keeps the answer in its own state", async () => {
      Object.assign(disk, {
        state: ["ids.json"],
        choice: "app",
        under: {},
        files: { "state/locations.json": listed("work") },
      });
      screens.askStorage.mockResolvedValueOnce({ folder: T2, dropbox: false });
      await startOf(true);
      expect(disk.written).toEqual([[WORK, JSON.stringify({ kind: "folder", folder: T2 })]]);
      // The first location's folder, had it one, is spared when the new one is kept.
      expect(reachable).toHaveBeenLastCalledWith(expect.anything(), T2, []);
    });

    // Two locations over one folder would each sync, and delete, the other's files.
    it("tells the folder screens which folders the other locations hold", async () => {
      Object.assign(disk, {
        state: ["ids.json"],
        choice: null,
        under: {},
        files: {
          "state/locations.json": listed("main"),
          [WORK]: JSON.stringify({ kind: "folder", folder: T2 }),
        },
      });
      disk.state = [];
      await startOf(true);
      expect(screens.askStorage).toHaveBeenCalledWith("Boojy Notes", null, [
        { folder: T2, location: "Work" },
      ]);
    });

    describe("listed, opened and added from Home", () => {
      type Rows = {
        id: string;
        name: string;
        named: boolean;
        open: boolean;
        dropbox: string | null;
        phone: string | null;
        account: string | null;
        lastSynced: number | null;
      }[];
      const api = () =>
        (
          window as unknown as {
            boojyPhoneAPI: {
              locations: {
                list(): Promise<Rows>;
                open(id: string, saved: () => Promise<unknown>): Promise<void>;
                add(): Promise<string>;
                rename(id: string, name: string): Promise<void>;
                remove(id: string): Promise<void>;
              };
            };
          }
        ).boojyPhoneAPI.locations;
      const NONE = { account: null, lastSynced: null };
      const lists = () => disk.written.filter(([path]) => path === "state/locations.json");
      const two = async (extra: Record<string, string> = {}) => {
        Object.assign(disk, {
          state: ["ids.json"],
          choice: "app",
          under: {},
          files: { "state/locations.json": listed("main"), [WORK]: '{"kind":"app"}', ...extra },
        });
        await startOf(true);
      };

      // Asked for after the first frame, the list was missing from it: Settings drew
      // without its locations and Home's heading read "Phone", then both changed.
      it("has the list ready when the app renders, each location's files read once", async () => {
        await two({ "locations/work/state/binding.json": JSON.stringify({ folder: "Team" }) });
        for (const file of [WORK, "locations/work/state/binding.json", "state/binding.json"])
          expect(disk.reads.filter((path) => path === file)).toHaveLength(1);
        const { listed: ready } = api() as unknown as { listed: Rows };
        expect(ready[1]).toMatchObject({ name: "Work", open: false, dropbox: "Team" });
        expect(ready).toEqual(await api().list());
      });

      // The first has no name of its own until it is renamed: it reads as Home's heading does.
      it("names each one: its own name, else its Dropbox folder, else Phone", async () => {
        await two();
        expect(await api().list()).toEqual([
          {
            id: "main",
            name: "Phone",
            named: false,
            open: true,
            dropbox: null,
            phone: null,
            ...NONE,
          },
          {
            id: "work",
            name: "Work",
            named: true,
            open: false,
            dropbox: null,
            phone: null,
            ...NONE,
          },
        ]);
        await two({ "state/binding.json": JSON.stringify({ folder: "Personal" }) });
        expect((await api().list())[0]).toMatchObject({ name: "Personal", dropbox: "Personal" });
        await two({ "state/binding.json": JSON.stringify({ folder: "" }) });
        expect((await api().list())[0].name).toBe("Boojy Notes");
        // One with a name of its own that syncs keeps the name, and is a cloud.
        await two({ "locations/work/state/binding.json": JSON.stringify({ folder: "Team" }) });
        expect((await api().list())[1]).toMatchObject({ name: "Work", dropbox: "Team" });
        // And says where its notes are on the phone: its folder, as a person reads it.
        await two({ [WORK]: JSON.stringify({ kind: "folder", folder: T2 }) });
        expect((await api().list())[1].phone).toBe("Documents/Work");
      });

      // A closed one syncs nothing: what its own files say is all there is to show.
      it("says whose Dropbox a closed one syncs with and when it last did, from its own files", async () => {
        const binding = JSON.stringify({ folder: "Team", accountId: "dbid:B" });
        const about = { folder: "Team", accountId: "dbid:B", email: "sam@example.com" };
        const at = Date.now() - 60_000;
        const withAbout = (kept: object | string) =>
          two({
            "locations/work/state/binding.json": binding,
            "locations/work/state/dropbox-about.json":
              typeof kept === "string" ? kept : JSON.stringify(kept),
          });
        await withAbout({ ...about, lastSynced: at });
        expect((await api().list())[1]).toMatchObject({
          account: "sam@example.com",
          lastSynced: at,
        });
        // About another account or folder, damaged, or a time still to come: nothing is claimed.
        for (const kept of [
          { ...about, accountId: "dbid:C", lastSynced: at },
          { ...about, folder: "Other", lastSynced: at },
          "{",
        ]) {
          await withAbout(kept);
          expect((await api().list())[1]).toMatchObject({ dropbox: "Team", ...NONE });
        }
        await withAbout({ ...about, lastSynced: Date.now() + 86_400_000 });
        expect((await api().list())[1]).toMatchObject({
          account: "sam@example.com",
          lastSynced: null,
        });
      });

      it("is one location, listed, on a phone that never added another", async () => {
        Object.assign(disk, { state: ["ids.json"], choice: "app", under: {}, files: {} });
        await startOf(true);
        expect(await api().list()).toEqual([
          {
            id: "main",
            name: "Phone",
            named: false,
            open: true,
            dropbox: null,
            phone: null,
            ...NONE,
          },
        ]);
      });

      it("opens another only once the edits waiting are saved, by writing which is open", async () => {
        await two();
        const saved = vi.fn(async () => {
          expect(lists()).toEqual([]);
        });
        await api().open("work", saved);
        expect(saved).toHaveBeenCalledOnce();
        expect(lists()).toEqual([["state/locations.json", listed("work")]]);
        expect(() => api().open("nowhere", saved)).toThrow(/No such/);
      });

      // A press still fading holds the reload, not the saving and the writing ahead of it:
      // waited for first, it was time added to every switch.
      it("writes the list while a press fades, and starts again only once it has", async () => {
        await two();
        let fade = () => {};
        const faded = new Promise<void>((done) => (fade = done));
        let started = false;
        const opening = (
          api() as unknown as {
            open(
              id: string,
              saved: () => Promise<unknown>,
              before: Promise<unknown>,
            ): Promise<void>;
          }
        )
          .open("work", async () => {}, faded)
          .then(() => (started = true));
        await vi.waitFor(() => expect(lists()).toEqual([["state/locations.json", listed("work")]]));
        expect(started).toBe(false);
        fade();
        await opening;
        expect(started).toBe(true);
      });

      // The desktop's Add folder…: the picker, and the folder joins the list under its own name.
      it("adds the folder Android grants under its own name, its choice written before the list", async () => {
        await two();
        const NEW = { tree: "new", root: "primary:Documents/Recipes" };
        Object.assign(picker, { answer: { picked: true, ...NEW }, holds: ["Soup.md"] });
        const answer = await api().add();
        const [[choiceAt, choice], [listAt, list]] = disk.written;
        expect(choiceAt).toMatch(/^locations\/[a-z0-9]+\/state\/storage\.json$/);
        expect(JSON.parse(choice)).toEqual({ kind: "folder", folder: NEW });
        expect(listAt).toBe("state/locations.json");
        const kept = JSON.parse(list);
        // The open location stays open: nothing starts again.
        expect(kept.open).toBe("main");
        expect(kept.list.slice(0, 2)).toEqual([{ id: "main" }, { id: "work", name: "Work" }]);
        expect(kept.list[2].name).toBe("Recipes");
        expect(answer).toEqual({ added: kept.list[2].id });
        expect(choiceAt).toBe(`locations/${kept.list[2].id}/state/storage.json`);
        expect((await api().list()).map((l) => l.name)).toEqual(["Phone", "Work", "Recipes"]);
      });

      it("gives a folder named as another location is the next free name", async () => {
        await two();
        Object.assign(picker, {
          answer: { picked: true, tree: "w2", root: "primary:Downloads/work" },
          holds: [],
        });
        await api().add();
        expect(JSON.parse(lists()[0][1]).list[2].name).toBe("work 2");
      });

      // No two locations share files; another's own grant is never given back.
      it("refuses a folder another location, or the open one, keeps its notes in", async () => {
        Object.assign(disk, {
          state: ["ids.json"],
          choice: "folder",
          under: { folder: T1 },
          files: {
            "state/locations.json": listed("main"),
            [WORK]: JSON.stringify({ kind: "folder", folder: T2 }),
          },
        });
        await startOf(true);
        disk.written.length = 0;
        released.length = 0;
        const PERSONAL = { location: "Phone", folder: "Documents/Personal" };
        const TEAM = { location: "Work", folder: "Documents/Work" };
        for (const [tree, answer] of [
          ["t1", { inUse: "same", ...PERSONAL }],
          ["t2", { inUse: "same", ...TEAM }],
          ["t1/Sub", { inUse: "inside", ...PERSONAL }],
          ["t2/Sub/Deep", { inUse: "inside", ...TEAM }],
        ] as const) {
          Object.assign(picker, { answer: { picked: true, tree, root: "primary:x" }, holds: [] });
          expect(await api().add()).toEqual(answer);
        }
        // One of its own under another's is given back; the locations' own are not.
        expect(released).toEqual(["t1/Sub", "t2/Sub/Deep"]);
        expect(disk.written).toEqual([]);
      });

      it("adds nothing when Android's screen is left, or the folder is not on the phone", async () => {
        await two();
        Object.assign(picker, { answer: { picked: false }, holds: [] });
        expect(await api().add()).toBe("cancelled");
        Object.assign(picker, { answer: { picked: false, refused: "cloud" }, holds: [] });
        expect(await api().add()).toBe("refused");
        expect(disk.written).toEqual([]);
      });

      it("renames one in the app alone, at once, and refuses a name another shows", async () => {
        await two();
        await api().rename("work", " Journal ");
        expect(JSON.parse(lists()[0][1]).list).toEqual([
          { id: "main" },
          { id: "work", name: "Journal" },
        ]);
        expect((await api().list())[1].name).toBe("Journal");
        // The first can take a name of its own; its own name is no clash.
        await api().rename("main", "Phone");
        expect((await api().list())[0]).toMatchObject({ name: "Phone", named: true });
        await expect(api().rename("work", "phone")).rejects.toThrow(/Another location/);
      });

      // Forgotten, never deleted: its folder is outside the app's storage.
      it("removes a closed one from the list and gives its folder's grant back; never the open one", async () => {
        await two({ [WORK]: JSON.stringify({ kind: "folder", folder: T2 }) });
        released.length = 0;
        await api().remove("work");
        expect(JSON.parse(lists()[0][1])).toEqual({ open: "main", list: [{ id: "main" }] });
        expect(released).toEqual(["t2"]);
        expect(await api().list()).toHaveLength(1);
        await expect(api().remove("main")).rejects.toThrow(/open storage location/);
      });

      // Two locations over one Dropbox folder would each take the other's notes for its own.
      it("tells sync which Dropbox folders the other locations sync with", async () => {
        await two({ "locations/work/state/binding.json": JSON.stringify({ folder: "Team" }) });
        expect(await syncTaken.ask()).toMatchObject([{ folder: "Team" }]);
        await two();
        expect(await syncTaken.ask()).toEqual([]);
      });

      // A list that couldn't be read opens the first location alone: written back, the rest are lost.
      it("adds nothing while the list can't be read", async () => {
        Object.assign(disk, {
          state: ["ids.json"],
          choice: "app",
          under: {},
          files: { "state/locations.json": "{" },
        });
        await startOf(true);
        Object.assign(picker, {
          answer: { picked: true, tree: "n", root: "primary:Documents/N" },
          holds: [],
        });
        await expect(api().add()).rejects.toThrow(/couldn't be read/);
        expect(disk.written).toEqual([]);
      });
    });

    it("opens the folder the open location chose, never another's", async () => {
      Object.assign(disk, {
        state: ["ids.json"],
        choice: "folder",
        under: { folder: T1 },
        files: {
          "state/locations.json": listed("main"),
          [WORK]: JSON.stringify({ kind: "folder", folder: T2 }),
        },
      });
      await startOf(true);
      expect(reached).toHaveBeenCalledWith(T1);
      expect(reachable).not.toHaveBeenCalled();
      expect(disk.written).toEqual([]);
    });

    // A choice from before the folder was kept: Android's grant was the only record of it.
    it("takes the grant no other location holds for a folder chosen before it was kept", async () => {
      Object.assign(disk, {
        state: ["ids.json"],
        choice: "folder",
        under: {},
        files: {
          "state/locations.json": listed("main"),
          [WORK]: JSON.stringify({ kind: "folder", folder: T2 }),
        },
      });
      reachable.mockResolvedValueOnce(T1);
      await startOf(true);
      expect(reachable).toHaveBeenCalledWith(expect.anything(), undefined, ["t2"]);
      expect(disk.written).toEqual([
        ["state/storage.json", JSON.stringify({ kind: "folder", folder: T1 })],
      ]);
    });

    it("asks for the open location's folder again when it is out of reach, sparing the others'", async () => {
      Object.assign(disk, {
        state: ["ids.json"],
        choice: "folder",
        under: { folder: T1 },
        files: {
          "state/locations.json": listed("main"),
          [WORK]: JSON.stringify({ kind: "folder", folder: T2 }),
        },
      });
      reached.mockResolvedValueOnce(null);
      await startOf(true);
      expect(screens.askFolderAgain).toHaveBeenCalledOnce();
      expect(reachable).toHaveBeenCalledWith(
        expect.anything(),
        { tree: "again", root: "primary:Documents/Again" },
        ["t2"],
      );
    });
  });

  it("looks for other apps' changes when the app comes back to the front, with a folder", async () => {
    Object.assign(disk, { state: ["ids.json"], choice: "folder" });
    reachable.mockResolvedValueOnce({ tree: "t", root: "primary:Documents/Boojy Notes" });
    await startOf(true);
    expect(checkOutside).not.toHaveBeenCalled();
    device.stateChange?.({ isActive: true });
    expect(checkOutside).toHaveBeenCalledWith({ thorough: true });
  });

  // A start that reads every note compares each with its file; one that took
  // the text it kept has compared nothing, so it owes the thorough look.
  it("looks thoroughly soon after a start that took kept text, and not after one that read every note", async () => {
    vi.useFakeTimers();
    try {
      for (const believed of [false, true]) {
        checkOutside.mockClear();
        vaultSays.believed = believed;
        Object.assign(disk, { state: ["ids.json"], choice: "folder" });
        reachable.mockResolvedValue({ tree: "t", root: "primary:Documents/Boojy Notes" });
        await startOf(true);
        await vi.advanceTimersByTimeAsync(3999);
        expect(checkOutside).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1);
        expect(checkOutside.mock.calls).toEqual(believed ? [[{ thorough: true }]] : []);
      }
    } finally {
      vaultSays.believed = false;
      reachable.mockResolvedValue(null);
      vi.useRealTimers();
    }
  });

  it("leaves that look to the return to the front when the app went to the background first", async () => {
    vi.useFakeTimers();
    try {
      vaultSays.believed = true;
      Object.assign(disk, { state: ["ids.json"], choice: "folder" });
      reachable.mockResolvedValue({ tree: "t", root: "primary:Documents/Boojy Notes" });
      await startOf(true);
      checkOutside.mockClear();
      device.stateChange?.({ isActive: false });
      await vi.advanceTimersByTimeAsync(8000);
      expect(checkOutside).not.toHaveBeenCalled();
    } finally {
      vaultSays.believed = false;
      reachable.mockResolvedValue(null);
      vi.useRealTimers();
    }
  });

  // Nothing else writes the app's own storage.
  it("never looks when the notes are in the app's own storage", async () => {
    Object.assign(disk, { state: ["ids.json"], choice: "app" });
    await startOf(true);
    expect(device.stateChange).toBeNull();
  });

  const TO = { tree: "to", root: "primary:Documents/Boojy Notes" };
  const storage = () => disk.written.filter(([path]) => path === "state/storage.json");

  describe("with a move to a folder under way", () => {
    it("copies, makes the folder the choice, then clears the app's copies, in that order", async () => {
      Object.assign(disk, { state: ["ids.json"], choice: "app", under: { moving: TO } });
      const order: string[] = [];
      move.copyNotes.mockImplementationOnce(async () => {
        order.push(`copy, ${storage().length} written`);
      });
      move.clearCopied.mockImplementationOnce(async () => {
        order.push(`clear after ${storage().at(-1)?.[1]}`);
      });
      await startOf(true);
      expect(order).toEqual([
        "copy, 0 written",
        `clear after ${JSON.stringify({ kind: "folder", folder: TO, clearing: true })}`,
      ]);
      expect(storage().at(-1)?.[1]).toBe(JSON.stringify({ kind: "folder", folder: TO }));
      expect(reachable).toHaveBeenCalledWith(expect.anything(), TO, []);
      expect(screens.sayNotMoved).not.toHaveBeenCalled();
      // The app is in the folder: other apps' changes are looked for.
      expect(device.stateChange).not.toBeNull();
    });

    it("failed, keeps the notes in the app's storage, gives the folder back and says so", async () => {
      Object.assign(disk, { state: ["ids.json"], choice: "app", under: { moving: TO } });
      screens.sayNotMoved.mockClear();
      move.clearCopied.mockClear();
      released.length = 0;
      move.copyNotes.mockRejectedValueOnce(new Error("No space left"));
      await startOf(true);
      expect(storage()).toEqual([["state/storage.json", '{"kind":"app"}']]);
      expect(released).toEqual(["to"]);
      expect(screens.sayNotMoved).toHaveBeenCalledWith("No space left");
      expect(move.clearCopied).not.toHaveBeenCalled();
      expect(device.stateChange).toBeNull();
    });

    // Copies cut short stay in the journal for the same move to finish. Given up, they
    // would be written into whichever folder a later move chose.
    it("failed, leaves no copy in the journal for a later move to write", async () => {
      Object.assign(disk, {
        state: ["ids.json"],
        choice: "app",
        under: { moving: TO },
        files: { "journal/a-0": "x", "journal/a-1": "y" },
      });
      move.copyNotes.mockRejectedValueOnce(new Error("No space left"));
      await startOf(true);
      disk.files = {};
      expect(disk.removed).toEqual(["journal/a-0", "journal/a-1"]);
    });

    it("killed while clearing, clears at the next start", async () => {
      Object.assign(disk, { state: ["ids.json"], choice: "folder", under: { clearing: true } });
      move.copyNotes.mockClear();
      move.clearCopied.mockClear();
      reachable.mockResolvedValueOnce(TO);
      await startOf(true);
      expect(move.copyNotes).not.toHaveBeenCalled();
      expect(move.clearCopied).toHaveBeenCalledOnce();
      expect(storage()).toEqual([
        ["state/storage.json", JSON.stringify({ kind: "folder", folder: TO })],
      ]);
    });

    // The folder is where the notes are from the flip on, whatever the clearing does.
    it("opens the folder even when clearing fails, and tries again next time", async () => {
      Object.assign(disk, { state: ["ids.json"], choice: "folder", under: { clearing: true } });
      move.clearCopied.mockRejectedValueOnce(new Error("busy"));
      reachable.mockResolvedValueOnce(TO);
      await startOf(true);
      expect(storage()).toEqual([]);
      expect(device.stateChange).not.toBeNull();
    });
  });

  describe("Move notes to a folder", () => {
    type Move = (saved: () => Promise<unknown>) => Promise<string>;
    const offered = () =>
      (window as unknown as { boojyPhoneAPI: { moveToFolder?: Move } }).boojyPhoneAPI.moveToFolder;
    const inApp = async () => {
      Object.assign(disk, { state: ["ids.json"], choice: "app", under: {} });
      await startOf(true);
      released.length = 0;
      return offered() as Move;
    };

    it("is offered only while the notes are in the app's storage, on Android", async () => {
      expect(await inApp()).toBeTypeOf("function");
      Object.assign(disk, { state: ["ids.json"], choice: "app", under: {} });
      await startOf(false);
      expect(offered()).toBeUndefined();
      Object.assign(disk, { state: ["ids.json"], choice: "folder", under: {} });
      reachable.mockResolvedValueOnce(TO);
      await startOf(true);
      expect(offered()).toBeUndefined();
    });

    it("records the move only once the edits waiting are saved", async () => {
      const moveToFolder = await inApp();
      Object.assign(picker, { answer: { picked: true, ...TO }, holds: [".nomedia"] });
      const saved = vi.fn(async () => {
        expect(storage()).toEqual([]);
      });
      expect(await moveToFolder(saved)).toBe("moving");
      expect(saved).toHaveBeenCalledOnce();
      expect(storage()).toEqual([
        ["state/storage.json", JSON.stringify({ kind: "app", moving: TO })],
      ]);
    });

    // Nothing is merged: whose note wins is a question nobody was asked.
    it("refuses a folder that holds anything, and gives it back", async () => {
      const moveToFolder = await inApp();
      Object.assign(picker, { answer: { picked: true, ...TO }, holds: ["Diary.md"] });
      const saved = vi.fn(async () => {});
      expect(await moveToFolder(saved)).toBe("not-empty");
      expect(released).toEqual(["to"]);
      expect(saved).not.toHaveBeenCalled();
      expect(storage()).toEqual([]);
    });

    // Its grant is the other location's: given back, that location would lose its notes folder.
    it("refuses another location's folder, and keeps its grant", async () => {
      Object.assign(disk, {
        state: ["ids.json"],
        choice: "app",
        under: {},
        files: {
          "state/locations.json": JSON.stringify({
            open: "main",
            list: [{ id: "main" }, { id: "w" }],
          }),
          "locations/w/state/storage.json": JSON.stringify({ kind: "folder", folder: TO }),
        },
      });
      await startOf(true);
      released.length = 0;
      Object.assign(picker, { answer: { picked: true, ...TO }, holds: ["Diary.md"] });
      expect(await (offered() as Move)(async () => {})).toEqual({
        inUse: "same",
        location: "Phone",
        folder: "Documents/Boojy Notes",
      });
      disk.files = {};
      expect(released).toEqual([]);
      expect(storage()).toEqual([]);
    });

    // A folder over or under another location's is refused too, and its own grant given back.
    it("gives back a folder inside another location's, which no location would hold", async () => {
      Object.assign(disk, {
        state: ["ids.json"],
        choice: "app",
        under: {},
        files: {
          "state/locations.json": JSON.stringify({
            open: "main",
            list: [{ id: "main" }, { id: "w" }],
          }),
          "locations/w/state/storage.json": JSON.stringify({ kind: "folder", folder: TO }),
        },
      });
      await startOf(true);
      released.length = 0;
      Object.assign(picker, {
        answer: { picked: true, tree: "to/Sub", root: "primary:Documents/Boojy Notes/Sub" },
        holds: [],
      });
      expect(await (offered() as Move)(async () => {})).toEqual({
        inUse: "inside",
        location: "Phone",
        folder: "Documents/Boojy Notes",
      });
      disk.files = {};
      expect(released).toEqual(["to/Sub"]);
    });

    // The folders other locations hold are read at the press: one added since the start counts.
    it("refuses the folder of a location added since the app started", async () => {
      const moveToFolder = await inApp();
      Object.assign(picker, { answer: { picked: true, ...TO }, holds: [] });
      const { locations } = (
        window as unknown as { boojyPhoneAPI: { locations: { add(): Promise<unknown> } } }
      ).boojyPhoneAPI;
      expect(await locations.add()).toEqual({ added: expect.any(String) });
      // The disk as the add left it: the list, and the new location's choice.
      disk.files = Object.fromEntries(disk.written);
      disk.written.length = 0;
      released.length = 0;
      expect(await moveToFolder(async () => {})).toEqual({
        inUse: "same",
        location: "Boojy Notes",
        folder: "Documents/Boojy Notes",
      });
      disk.files = {};
      expect(released).toEqual([]);
      expect(storage()).toEqual([]);
    });

    it("does nothing when Android's screen is left, or the folder is not on the phone", async () => {
      const moveToFolder = await inApp();
      Object.assign(picker, { answer: { picked: false }, holds: [] });
      expect(await moveToFolder(async () => {})).toBe("cancelled");
      Object.assign(picker, { answer: { picked: false, refused: "cloud" }, holds: [] });
      expect(await moveToFolder(async () => {})).toBe("refused");
      expect(storage()).toEqual([]);
    });
  });
});
