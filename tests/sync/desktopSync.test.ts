import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ReadableStream } from "node:stream/web";
import { createDesktopSync, overlap } from "../../electron/sync/desktopSync";
import { dropboxFetch } from "../../electron/sync/dropboxFetch";
import { createVaultStore } from "../../electron/sync/vaultStore";
import { createPrivateFiles, type Sealer } from "../../electron/sync/privateFiles";
import { createSignInPage, SIGN_IN_PORT } from "../../electron/sync/signInPage";
import type { ConnectQuestions } from "../../src/sync/syncFolder";
import type { SyncDevice } from "../../src/sync/syncWorker";
import { dropboxServer } from "../../e2e/electron/dropboxServer";

let root: string;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "boojy-desktop-sync-"));
  vi.spyOn(console, "log").mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(root, { recursive: true, force: true });
});

const flip = (bytes: Uint8Array) => Buffer.from(bytes.map((b) => b ^ 0x55));
const sealer = (available = true): Sealer => ({
  available: () => available,
  seal: (text) => flip(Buffer.from(text)),
  open: (bytes) => flip(bytes).toString(),
});
const bytes = (text: string) => new TextEncoder().encode(text);
const text = (read: Uint8Array | null) => read && new TextDecoder().decode(read);
const SIGN_IN = "state/dropbox.json";

describe("a location's private files", () => {
  it("seals the sign-in, and only that", async () => {
    const files = createPrivateFiles(root, sealer());
    await files.write(SIGN_IN, bytes("a secret"));
    await files.write("state/binding.json", bytes("{}"));
    expect(fs.readFileSync(path.join(root, SIGN_IN), "latin1")).not.toContain("secret");
    expect(fs.readFileSync(path.join(root, "state/binding.json"), "utf8")).toBe("{}");
    expect(text(await createPrivateFiles(root, sealer()).read(SIGN_IN))).toBe("a secret");
  });

  it("writes no sign-in where the system has no key store: it lasts for this run", async () => {
    const files = createPrivateFiles(root, sealer(false));
    await files.write(SIGN_IN, bytes("a secret"));
    expect(fs.readdirSync(root)).toEqual([]);
    expect(text(await files.read(SIGN_IN))).toBe("a secret");
    expect(await createPrivateFiles(root, sealer(false)).read(SIGN_IN)).toBeNull();
  });

  it("removes a sign-in sealed before the key store went", async () => {
    await createPrivateFiles(root, sealer()).write(SIGN_IN, bytes("a secret"));
    await createPrivateFiles(root, sealer(false)).remove(SIGN_IN);
    expect(fs.existsSync(path.join(root, SIGN_IN))).toBe(false);
  });
});

describe("the sign-in's page", () => {
  const at = (rest: string) => `http://127.0.0.1:${SIGN_IN_PORT}${rest}`;

  it("takes only its own sign-in's answer, then listens no more", async () => {
    const answered = vi.fn();
    const opened = vi.fn(async (_: string) => {});
    const page = createSignInPage(opened).signInPage({ answered, left: vi.fn() });
    expect(page.redirectUri).toBe(`http://localhost:${SIGN_IN_PORT}/oauth`);
    try {
      await page.open("https://www.dropbox.com/oauth2/authorize?state=mine");
      expect(opened).toHaveBeenCalledOnce();
      for (const stray of ["/", "/oauth", "/oauth?state=another&error=access_denied"]) {
        expect((await fetch(at(stray))).status, stray).toBe(404);
      }
      expect(answered).not.toHaveBeenCalled();
      const reply = await fetch(at("/oauth?state=mine&code=abc"));
      expect(await reply.text()).toContain("Go back to Boojy Notes");
      expect(reply.headers.get("cache-control")).toBe("no-store");
      expect(answered.mock.calls[0][0].get("code")).toBe("abc");
    } finally {
      await page.end();
    }
    await expect(fetch(at("/oauth?state=mine"))).rejects.toThrow();
  });

  it("is cancelled when nobody comes back, and says when its address is taken", async () => {
    vi.useFakeTimers();
    const left = vi.fn();
    const page = createSignInPage(async () => {}).signInPage({ answered: vi.fn(), left });
    vi.advanceTimersByTime(11 * 60_000);
    vi.useRealTimers();
    expect(left).toHaveBeenCalledOnce();
    const other = createSignInPage(async () => {}).signInPage({ answered: vi.fn(), left: vi.fn() });
    try {
      await page.open("https://a.example/?state=1");
      await expect(other.open("https://a.example/?state=2")).rejects.toThrow("EADDRINUSE");
    } finally {
      await page.end();
      await other.end();
    }
  });
});

describe("reaching Dropbox", () => {
  it("tells any failure as a page would, so sync reads it as offline", async () => {
    const send = vi.fn().mockRejectedValue(new Error("net::ERR_INTERNET_DISCONNECTED"));
    const failure = await dropboxFetch(send)("https://api.dropboxapi.com/2/x").catch((e) => e);
    expect(failure).toBeInstanceOf(TypeError);
    expect(failure.message).toContain("Failed to fetch");
  });

  it("goes to Dropbox itself unless a test's server stands in", async () => {
    const send = vi.fn().mockResolvedValue(new Response());
    await dropboxFetch(send)("https://api.dropboxapi.com/2/x");
    await dropboxFetch(send, "http://127.0.0.1:1")("https://api.dropboxapi.com/2/x");
    expect(send.mock.calls.map(([url]) => url)).toEqual([
      "https://api.dropboxapi.com/2/x",
      "http://127.0.0.1:1/api.dropboxapi.com/2/x",
    ]);
  });
});

describe("a slow line", () => {
  afterEach(() => void vi.useRealTimers());
  const hung = (_: unknown, init?: RequestInit) =>
    new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
    });
  const failsWithin = async (ms: number, work: Promise<unknown>) => {
    const failed = vi.fn();
    work.catch(failed);
    await vi.advanceTimersByTimeAsync(ms);
    return failed.mock.calls.length === 1;
  };

  it("gives an upload the time its size needs, and anything else a minute", async () => {
    vi.useFakeTimers();
    const send = dropboxFetch(hung as typeof fetch);
    const upload = send("https://content.dropboxapi.com/2/files/upload", {
      body: new Uint8Array(100 * 1024 * 1024),
    });
    expect(await failsWithin(50 * 60_000, upload)).toBe(false);
    expect(await failsWithin(10 * 60_000, upload)).toBe(true);
    expect(await failsWithin(61_000, send("https://api.dropboxapi.com/2/x"))).toBe(true);
  });

  it("waits for a download as long as more of it arrives, and no longer", async () => {
    vi.useFakeTimers();
    let sent = 0;
    const slow = new Response(
      new ReadableStream({
        pull: (to) =>
          new Promise((resolve) => {
            if (sent++ === 5) return; // the line goes quiet
            setTimeout(() => {
              to.enqueue(new Uint8Array([sent]));
              resolve();
            }, 40_000);
          }),
      }) as BodyInit,
    );
    const send = dropboxFetch((async (_: string, init?: RequestInit) => {
      const from = slow.body?.getReader();
      return new Response(
        new ReadableStream({
          start: (to) => init?.signal?.addEventListener("abort", () => to.error(new Error("cut"))),
          pull: async (to) => {
            const { value } = (await from?.read()) ?? {};
            to.enqueue(value);
          },
        }) as BodyInit,
      );
    }) as typeof fetch);
    const answer = await send("https://content.dropboxapi.com/2/files/download");
    const reading = answer.arrayBuffer();
    expect(await failsWithin(190_000, reading)).toBe(false);
    expect(await failsWithin(100_000, reading)).toBe(true);
    await expect(reading).rejects.toThrow("Failed to fetch");
  });
});

/** Someone who signs in the moment the page opens. */
const answersAtOnce: SyncDevice["signInPage"] = ({ answered }) => ({
  redirectUri: "http://localhost/oauth",
  async open(url) {
    const state = new URL(url).searchParams.get("state") ?? "";
    answered(new URLSearchParams({ code: "c", state }));
  },
  close() {},
  async end() {},
});

describe("the sign-in page, asked for again", () => {
  it("opens the same page while the sign-in is waited for, and nothing after", async () => {
    const opened = vi.fn(async (_: string) => {});
    const { signInPage, openAgain } = createSignInPage(opened);
    await openAgain();
    expect(opened).not.toHaveBeenCalled();
    const page = signInPage({ answered: vi.fn(), left: vi.fn() });
    await page.open("https://a.example/?state=1");
    await openAgain();
    await page.end();
    await openAgain();
    expect(opened.mock.calls).toEqual([
      ["https://a.example/?state=1"],
      ["https://a.example/?state=1"],
    ]);
  });
});

describe("one location at a time", () => {
  const make = (
    server: { url: string },
    dropboxFolders: string[] = [],
    { keyStore = true, page }: { keyStore?: boolean; page?: SyncDevice["signInPage"] } = {},
  ) => {
    const sync = createDesktopSync({
      stateDir: path.join(root, "state"),
      sealer: sealer(keyStore),
      device: {
        name: "Mac",
        fetch: dropboxFetch(fetch, server.url),
        signInPage: (on) => page?.(on) ?? answersAtOnce(on),
      },
      trash: async (file) => fs.rmSync(file),
      dropboxFolders: async () => dropboxFolders,
      locations: () => listed,
      onStatus: () => {},
      onVaultFile: () => {},
    });
    return sync;
  };
  const vault = (name: string, notes: Record<string, string>) => {
    const dir = path.join(root, name);
    fs.mkdirSync(dir, { recursive: true });
    for (const [note, body] of Object.entries(notes)) fs.writeFileSync(path.join(dir, note), body);
    return dir;
  };
  /** The storage locations in the app's list. */
  let listed: string[] = [];
  afterEach(() => {
    listed = [];
  });
  const yes = { folder: async () => "", confirm: async () => "connect" as const };
  const settled = (sync: ReturnType<typeof make>) =>
    vi.waitFor(() => expect(sync.status().state).toBe("synced"), { timeout: 8000 });

  it("stops the one left, and goes on from its record when it is opened again", async () => {
    const server = await dropboxServer();
    const sync = make(server);
    try {
      const a = vault("A", { "A.md": "a" });
      const b = vault("B", { "B.md": "b" });
      await sync.open(a);
      await sync.connect(yes);
      await settled(sync);
      await sync.open(b);
      expect(sync.status().state).toBe("off");
      server.dropbox.macDelete("A.md");
      await server.dropbox.macWrite("New.md", "new");
      await sync.settle(100);
      expect(fs.readdirSync(a)).toEqual(["A.md"]);
      await sync.open(a);
      await vi.waitFor(() => expect(fs.readdirSync(a)).toEqual(["New.md"]), { timeout: 8000 });
      expect(fs.readdirSync(b)).toEqual(["B.md"]);
      await sync.open(b);
    } finally {
      server.close();
    }
  });

  it("keeps two locations off one Dropbox folder, and forgets a removed one's", async () => {
    const server = await dropboxServer();
    const sync = make(server);
    const stateOf = () => fs.readdirSync(path.join(root, "state"));
    try {
      const a = vault("A", { "A.md": "a" });
      const b = vault("B", { "B.md": "b" });
      listed = [a, b];
      await sync.open(a);
      await sync.connect({ ...yes, folder: async () => "Work" });
      await settled(sync);
      expect(await sync.connectionOf(a)).toMatchObject({
        folder: "",
        accountId: "dbid:tester",
        email: "tester@example.com",
      });
      // The open one is not another of itself, and one that syncs already is left as it is.
      await sync.connect({ folder: async () => null, confirm: async () => null });

      await sync.open(b);
      const folder = vi.fn(async () => "Mine");
      await expect(sync.connect({ ...yes, folder })).rejects.toThrow(/Another storage location/);
      expect(folder).toHaveBeenCalledWith([], [""], "tester@example.com");
      expect(await sync.connectionOf(b)).toBeNull();

      const both = stateOf();
      await sync.forget(b); // open: never
      expect(stateOf()).toEqual(both);
      listed = [b];
      await sync.forget(a);
      expect(stateOf()).toHaveLength(both.length - 1);
      expect(await sync.connectionOf(a)).toBeNull();
      expect(fs.readdirSync(a)).toEqual(["A.md"]);
      expect(server.dropbox.paths()).toEqual(["A.md"]);
      await sync.connect(yes);
      await settled(sync);
      await sync.open(a);
    } finally {
      server.close();
    }
  });

  // The first run's folder is only named until its person agrees.
  it("looks at a folder that isn't made yet as empty, and binds it only once it is", async () => {
    const server = await dropboxServer();
    const sync = make(server);
    try {
      await server.dropbox.macWrite("Theirs.md", "t");
      const dir = path.join(root, "Notes");
      await sync.open(dir);
      const contents = vi.fn();
      const seen: ConnectQuestions["confirm"] = async (plan) => {
        contents(await plan.contents);
        return "connect";
      };
      await expect(sync.connect({ ...yes, confirm: seen })).rejects.toThrow(/isn't there/);
      expect(contents).toHaveBeenCalledWith({ here: false, dropbox: true });
      expect(await sync.connectionOf(dir)).toBeNull();
      expect(fs.existsSync(dir)).toBe(false);
      await sync.connect({
        ...yes,
        confirm: async () => {
          fs.mkdirSync(dir);
          return "connect";
        },
      });
      await settled(sync);
      expect(fs.readdirSync(dir)).toEqual(["Theirs.md"]);
      await sync.open(vault("B", {}));
    } finally {
      server.close();
    }
  });

  // Windows often keeps Documents in OneDrive: only Dropbox's own folder is refused.
  it("syncs a folder another cloud's app keeps on this computer", async () => {
    const server = await dropboxServer();
    const sync = make(server, [path.join(root, "Dropbox")]);
    try {
      fs.mkdirSync(path.join(root, "OneDrive"));
      await sync.open(vault("OneDrive/Notes", { "A.md": "a" }));
      await sync.connect(yes);
      await settled(sync);
      expect(server.dropbox.paths()).toEqual(["A.md"]);
      await sync.open(vault("B", {}));
    } finally {
      server.close();
    }
  });

  it("stays signed in over a switch and back, where only this run of the app may keep it", async () => {
    const server = await dropboxServer();
    const sync = make(server, [], { keyStore: false });
    try {
      const a = vault("A", { "A.md": "a" });
      await sync.open(a);
      await sync.connect(yes);
      await settled(sync);
      await sync.open(vault("B", {}));
      await sync.open(a);
      await settled(sync);
      await sync.open(vault("B", {}));
    } finally {
      server.close();
    }
  });

  it("signs in again as often as asked: a new try, or another location, ends the last", async () => {
    const server = await dropboxServer();
    let answers = true;
    const opened = vi.fn(async (_: string) => {});
    const listening = createSignInPage(opened).signInPage;
    const sync = make(server, [], {
      page: (on) => (answers ? answersAtOnce(on) : listening(on)),
    });
    try {
      await sync.open(vault("A", { "A.md": "a" }));
      await sync.connect(yes);
      await settled(sync);
      answers = false;
      const tries = [sync.signInAgain(), sync.signInAgain()].map((t) => t.catch((e) => e.name));
      expect(await tries[0]).toBe("SignInCancelled");
      await vi.waitFor(() => expect(opened).toHaveBeenCalled());
      const third = sync.signInAgain().catch((e) => e.name);
      expect(await tries[1]).toBe("SignInCancelled");
      await vi.waitFor(() => expect(opened).toHaveBeenCalledTimes(2));
      const url = new URL(opened.mock.calls[1][0]);
      await sync.open(vault("B", {}));
      expect(await third).toBe("SignInCancelled");
      const late = `http://127.0.0.1:${SIGN_IN_PORT}/oauth?code=c&state=${url.searchParams.get("state")}`;
      await expect(fetch(late)).rejects.toThrow();
    } finally {
      server.close();
    }
  });

  it("leaves a connect whose location was switched away from", async () => {
    const server = await dropboxServer();
    const sync = make(server);
    try {
      await sync.open(vault("A", { "A.md": "a" }));
      // With no Dropbox, a note put back is nothing to sync: nothing is written.
      await sync.noteRestored("A.md");
      expect(fs.existsSync(path.join(root, "state"))).toBe(false);
      const connecting = sync.connect(yes);
      void sync.open(vault("B", {}));
      await expect(connecting).rejects.toMatchObject({ name: "SignInCancelled" });
      expect(server.dropbox.paths()).toEqual([]);
    } finally {
      server.close();
    }
  });

  it("refuses a folder in Dropbox's own, by its real path, or one that holds it", async () => {
    const inside = vault("Dropbox/Apps/Boojy Notes", {});
    const link = path.join(root, "Link");
    fs.symlinkSync(inside, link, "junction");
    const sync = make({ url: "http://127.0.0.1:1" }, [path.join(root, "Dropbox")]);
    for (const dir of [inside, link, root]) {
      await sync.open(dir);
      await expect(sync.connect(yes), dir).rejects.toMatchObject({ name: "InsideDropboxError" });
    }
    expect(overlap(path.join(root, "Dropbox"), vault("Dropbox notes", {}))).toBe(false);
  });
});

it("keeps the app's own renames through a restart, until a pass has taken them", async () => {
  const notesDir = path.join(root, "notes");
  fs.mkdirSync(notesDir);
  const state = createPrivateFiles(path.join(root, "state"), sealer());
  const begin = () => createVaultStore({ notesDir, state, trash: async () => {} });
  const vault = begin();
  const [first, second] = [
    { from: "New note.md", to: "Shop.md" },
    { from: "Shop.md", to: "Shopping list.md" },
  ];
  // The first read takes an extra turn. Without ordering the second rename
  // reaches the pass first, before the original name is known.
  const read = async (file: string) =>
    file === "state/binding.json" ? bytes('{"folder":""}') : null;
  const reads = vi
    .spyOn(state, "read")
    .mockImplementation(read)
    .mockImplementationOnce(async (file) => {
      await new Promise<void>((resolve) => setImmediate(resolve));
      return read(file);
    });
  const one = vault.noteMoved(first);
  const two = vault.noteMoved(second);
  const pass = vault.store.moved();
  await Promise.all([one, two]);
  reads.mockRestore();
  expect(await pass).toEqual([first, second]);
  const { store } = begin();
  expect(await store.moved()).toEqual([first, second]);
  await store.forgetMoved(1);
  expect(await begin().store.moved()).toEqual([second]);
  await store.forgetSync();
  expect(await store.moved()).toEqual([]);
  expect(await begin().store.moved()).toEqual([]);
  // No binding after disconnect: subsequent renames stay local.
  await begin().noteMoved(first);
  expect(await begin().store.moved()).toEqual([]);
});

it("keeps the rename chain when the first write fails and the next succeeds", async () => {
  const state = createPrivateFiles(path.join(root, "state"), sealer());
  await state.write("state/binding.json", bytes('{"folder":""}'));
  const begin = () => createVaultStore({ notesDir: root, state, trash: async () => {} });
  const vault = begin();
  vi.spyOn(state, "write").mockRejectedValueOnce(new Error("full"));
  const first = { from: "A.md", to: "B.md" };
  const second = { from: "B.md", to: "C.md" };
  const failed = vault.noteMoved(first);
  const saved = vault.noteMoved(second);
  await expect(failed).rejects.toThrow("full");
  await saved;
  expect(await begin().store.moved()).toEqual([first, second]);
});
