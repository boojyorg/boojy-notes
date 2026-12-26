import type { CDPSession, Page } from "@playwright/test";

/**
 * The Android app in the browser: its own start, vault, Home and gestures,
 * over a stand-in for the phone's file system (in memory, gone on a reload)
 * and its long-press feel. What it cannot show is Android's own part: the
 * real long press, the real buzz, the real scroller's fling.
 */

/** A window the size of a Pixel's, with a finger. */
export const PHONE = { viewport: { width: 412, height: 800 }, hasTouch: true };

interface Disk {
  files: Map<string, string>;
  dirs: Set<string>;
  felt: number;
}
type PhoneWindow = Window & { __phone: Disk };

/** Opens the app on `files` (vault path → text), pinned in the order given. */
export async function openPhone(page: Page, files: Record<string, string>, pinned: string[] = []) {
  const seed: Record<string, string> = {
    "state/storage.json": JSON.stringify({ kind: "app" }),
    ...Object.fromEntries(Object.entries(files).map(([rel, text]) => [`vault/${rel}`, text])),
  };
  if (pinned.length) seed["vault/.boojy/pinned.json"] = JSON.stringify({ version: 1, pinned });
  await page.addInitScript((given) => {
    const b64 = (text: string) => {
      let binary = "";
      for (const byte of new TextEncoder().encode(text)) binary += String.fromCharCode(byte);
      return btoa(binary);
    };
    const clean = (path = "") => path.split("/").filter(Boolean).join("/");
    const parent = (path: string) => path.split("/").slice(0, -1).join("/");
    const disk: Disk = { files: new Map(), dirs: new Set([""]), felt: 0 };
    const makeDirs = (path: string) => {
      for (let dir = path; dir; dir = parent(dir)) disk.dirs.add(dir);
    };
    for (const [path, text] of Object.entries(given)) {
      disk.files.set(path, b64(text));
      makeDirs(parent(path));
    }
    const missing = () => Object.assign(new Error("does not exist"), { code: "OS-PLUG-FILE-0008" });
    // A stamp the app can trust: well before it is listed.
    const mtime = Date.now() - 60_000;
    const entry = (path: string) => {
      const data = disk.files.get(path);
      if (data !== undefined) return { type: "file", size: atob(data).length, mtime };
      if (disk.dirs.has(path)) return { type: "directory", size: 0, mtime };
      throw missing();
    };
    const under = (dir: string, path: string) => path !== dir && path.startsWith(`${dir}/`);
    const filesystem: Record<string, (o: Record<string, string>) => unknown> = {
      stat: ({ path }) => entry(clean(path)),
      getUri: ({ path }) => ({ uri: `file:///${clean(path)}` }),
      mkdir: ({ path }) => makeDirs(clean(path)),
      readFile: ({ path }) => {
        const data = disk.files.get(clean(path));
        if (data === undefined) throw missing();
        return { data };
      },
      writeFile: ({ path, data }) => {
        disk.files.set(clean(path), data);
        return { uri: path };
      },
      deleteFile: ({ path }) => {
        if (!disk.files.delete(clean(path))) throw missing();
      },
      rmdir: ({ path }) => {
        const dir = clean(path);
        if ([...disk.files.keys(), ...disk.dirs].some((p) => under(dir, p)))
          throw new Error("not empty");
        disk.dirs.delete(dir);
      },
      readdir: ({ path }) => {
        const dir = clean(path);
        if (!disk.dirs.has(dir)) throw missing();
        return {
          files: [...disk.files.keys(), ...disk.dirs]
            .filter((p) => p && parent(p) === dir)
            .map((p) => ({ name: p.split("/").pop(), ...entry(p) })),
        };
      },
      rename: ({ from, to }) => {
        const [a, b] = [clean(from), clean(to)];
        entry(a);
        const moved = (p: string) => (p === a ? b : b + p.slice(a.length));
        for (const [p, data] of [...disk.files]) {
          if (p !== a && !under(a, p)) continue;
          disk.files.delete(p);
          disk.files.set(moved(p), data);
        }
        for (const p of [...disk.dirs]) {
          if (p !== a && !under(a, p)) continue;
          disk.dirs.delete(p);
          disk.dirs.add(moved(p));
        }
      },
    };
    const plugins: Record<string, Record<string, (o: Record<string, string>) => unknown>> = {
      Filesystem: filesystem,
      HoldFeel: { held: () => void disk.felt++ },
      Start: { shown: () => {} },
      // No folder was ever picked: the notes are in the app's own storage.
      FolderAccess: { persisted: () => ({ trees: [] }) },
    };
    Object.assign(window, {
      __phone: disk,
      CapacitorCustomPlatform: { name: "android" },
      Capacitor: {
        isNativePlatform: () => true,
        PluginHeaders: Object.entries(plugins).map(([name, methods]) => ({
          name,
          methods: Object.keys(methods).map((method) => ({ name: method, rtype: "promise" })),
        })),
        nativePromise: async (name: string, method: string, options: Record<string, string>) =>
          plugins[name][method](options ?? {}),
      },
    });
  }, seed);
  await page.goto("/");
  // Home may draw before its notes are read.
  await page.locator(".sidebar-scroll [role='tree']").waitFor();
}

/** The vault's notes on the stand-in disk, sorted. */
export const notesOnPhone = (page: Page) =>
  page.evaluate(() =>
    [...(window as unknown as PhoneWindow).__phone.files.keys()]
      .filter((p) => p.startsWith("vault/") && p.endsWith(".md"))
      .map((p) => p.slice("vault/".length))
      .sort(),
  );

/** The pins as the vault's file has them, in order. */
export const pinsOnPhone = (page: Page) =>
  page.evaluate(() => {
    const data = (window as unknown as PhoneWindow).__phone.files.get("vault/.boojy/pinned.json");
    return data ? (JSON.parse(atob(data)).pinned as string[]) : [];
  });

/** How many times the phone was told to buzz. */
export const holdsFelt = (page: Page) =>
  page.evaluate(() => (window as unknown as PhoneWindow).__phone.felt);

/** One finger, through CDP, so the page sees real touch events and Chromium really scrolls. */
export function finger(cdp: CDPSession) {
  const send = (
    type: "touchStart" | "touchMove" | "touchEnd" | "touchCancel",
    at?: [number, number],
  ) =>
    cdp.send("Input.dispatchTouchEvent", { type, touchPoints: at ? [{ x: at[0], y: at[1] }] : [] });
  return {
    down: (x: number, y: number) => send("touchStart", [x, y]),
    move: (x: number, y: number) => send("touchMove", [x, y]),
    up: () => send("touchEnd"),
    cancel: () => send("touchCancel"),
  };
}
