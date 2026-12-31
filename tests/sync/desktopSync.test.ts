import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDesktopSync, overlap } from "../../electron/sync/desktopSync";
import { dropboxFetch } from "../../electron/sync/dropboxFetch";
import { createPrivateFiles, type Sealer } from "../../electron/sync/privateFiles";
import { SIGN_IN_PORT, signInPage } from "../../electron/sync/signInPage";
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
    const page = signInPage(opened)({ answered, left: vi.fn() });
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
    const page = signInPage(async () => {})({ answered: vi.fn(), left });
    vi.advanceTimersByTime(11 * 60_000);
    vi.useRealTimers();
    expect(left).toHaveBeenCalledOnce();
    const other = signInPage(async () => {})({ answered: vi.fn(), left: vi.fn() });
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

describe("one location at a time", () => {
  const make = (server: { url: string }, dropboxFolders: string[] = []) => {
    const sync = createDesktopSync({
      stateDir: path.join(root, "state"),
      sealer: sealer(),
      device: {
        name: "Mac",
        fetch: dropboxFetch(fetch, server.url),
        signInPage: ({ answered }) => ({
          redirectUri: "http://localhost/oauth",
          async open(url) {
            const state = new URL(url).searchParams.get("state") ?? "";
            answered(new URLSearchParams({ code: "c", state }));
          },
          close() {},
          async end() {},
        }),
      },
      trash: async (file) => fs.rmSync(file),
      dropboxFolders: async () => dropboxFolders,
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
