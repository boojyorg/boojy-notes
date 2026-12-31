import { readdirSync, readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createSyncWorker, type SyncDevice, type SyncStore } from "../../src/sync/syncWorker";
import { memoryFiles } from "../phone/memoryFiles";

/** A device that is no phone: its own address, answered by the test. */
function computer(answer: (opened: URL) => URLSearchParams | null) {
  const seen = { opened: [] as URL[], closed: 0, ended: 0 };
  const device: SyncDevice = {
    signInPage: ({ answered, left }) => ({
      redirectUri: "http://localhost:1234/oauth",
      async open(url) {
        const opened = new URL(url);
        seen.opened.push(opened);
        const params = answer(opened);
        if (params) answered(params);
        else left();
      },
      close: () => seen.closed++,
      end: async () => {
        seen.ended++;
      },
    }),
    watch() {},
  };
  return { device, seen };
}
const ask = { folder: async () => "", confirm: async () => "connect" as const };
const store = {} as SyncStore; // No sign-in here gets as far as the notes.

describe("the sync worker on any device", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("signs in through the device's own address, and gives Dropbox the same one for the code", async () => {
    const asked: URLSearchParams[] = [];
    vi.stubGlobal("fetch", async (_url: string, init: { body: unknown }) => {
      asked.push(new URLSearchParams(String(init.body)));
      return new Response("{}", { status: 400 });
    });
    const { device, seen } = computer(
      (opened) => new URLSearchParams({ code: "c", state: opened.searchParams.get("state") ?? "" }),
    );
    await expect(createSyncWorker(memoryFiles(), store, device).connect(ask)).rejects.toThrow();
    expect(seen.opened[0].searchParams.get("redirect_uri")).toBe("http://localhost:1234/oauth");
    expect(asked[0].get("redirect_uri")).toBe("http://localhost:1234/oauth");
    expect(asked[0].get("code")).toBe("c");
    expect(seen).toMatchObject({ closed: 1, ended: 1 });
  });

  it("refuses an answer to some other sign-in, asking Dropbox nothing", async () => {
    const fetched = vi.fn();
    vi.stubGlobal("fetch", fetched);
    const { device, seen } = computer(() => new URLSearchParams({ code: "c", state: "other" }));
    await expect(createSyncWorker(memoryFiles(), store, device).connect(ask)).rejects.toThrow(
      "Sign-in failed",
    );
    expect(fetched).not.toHaveBeenCalled();
    expect(seen.ended).toBe(1);
  });

  it("takes coming back without an answer as a cancel, leaving nothing kept", async () => {
    const files = memoryFiles();
    const { device, seen } = computer(() => null);
    await expect(createSyncWorker(files, store, device).connect(ask)).rejects.toMatchObject({
      name: "SignInCancelled",
    });
    expect(await files.exists("state/sign-in.json")).toBe(false);
    expect(await files.exists("state/binding.json")).toBe(false);
    expect(seen.ended).toBe(1);
  });

  it("knows no one device: nothing in src/sync reaches for Capacitor, Electron or the phone", () => {
    for (const name of readdirSync("src/sync")) {
      const source = readFileSync(`src/sync/${name}`, "utf-8");
      expect(source, name).not.toMatch(/from "(@capacitor|electron|\.\.\/phone)/);
      expect(source, name).not.toMatch(/\bwindow\./);
    }
  });
});
