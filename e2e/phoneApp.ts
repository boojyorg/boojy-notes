import type { CDPSession, Page } from "@playwright/test";
import { contentHash } from "../src/sync/contentHash";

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
  /** The addresses the app opened in the phone's browser. */
  browsed: string[];
  /** Something Android tells the app (`appUrlOpen`, `resume`). */
  tell: (event: string, payload?: unknown) => void;
}
type PhoneWindow = Window & { __phone: Disk };

/**
 * Opens the app on `files` (vault path → text), pinned in the order given.
 * `kept` is the app's own state, by its path in the phone's storage.
 */
export async function openPhone(
  page: Page,
  files: Record<string, string>,
  pinned: string[] = [],
  kept: Record<string, unknown> = {},
  /** No storage chosen yet: the app opens on its welcome, not Home. */
  { firstRun = false } = {},
) {
  const seed: Record<string, string> = {
    ...(firstRun ? {} : { "state/storage.json": JSON.stringify({ kind: "app" }) }),
    ...Object.fromEntries(Object.entries(files).map(([rel, text]) => [`vault/${rel}`, text])),
    ...Object.fromEntries(Object.entries(kept).map(([path, v]) => [path, JSON.stringify(v)])),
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
    const heard = new Map<string, { event: string; listener: (payload: unknown) => void }>();
    let listeners = 0;
    const disk: Disk = {
      files: new Map(),
      dirs: new Set([""]),
      felt: 0,
      browsed: [],
      tell: (event, payload = {}) => {
        for (const on of [...heard.values()]) if (on.event === event) on.listener(payload);
      },
    };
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
      readFile: ({ path, length }) => {
        const data = disk.files.get(clean(path));
        if (data === undefined) throw missing();
        return { data: length ? btoa(atob(data).slice(0, Number(length))) : data };
      },
      writeFile: ({ path, data }) => {
        disk.files.set(clean(path), data);
        return { uri: path };
      },
      appendFile: ({ path, data }) => {
        const had = disk.files.get(clean(path));
        if (had === undefined) throw missing();
        disk.files.set(clean(path), btoa(atob(had) + atob(data)));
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
      // Its folder screen is always left without one.
      FolderAccess: {
        persisted: () => ({ trees: [] }),
        ensureDefault: ({ name }) => ({ made: true, initial: name }),
        pick: () => ({ picked: false }),
      },
      Browser: { open: ({ url }) => void disk.browsed.push(url), close: () => {} },
      App: {
        removeListener: ({ callbackId }) => void heard.delete(callbackId),
        minimizeApp: () => {},
      },
    };
    const calledBack = [{ name: "addListener", rtype: "callback" }];
    Object.assign(window, {
      __phone: disk,
      CapacitorCustomPlatform: { name: "android" },
      Capacitor: {
        isNativePlatform: () => true,
        PluginHeaders: Object.entries(plugins).map(([name, methods]) => ({
          name,
          methods: [
            ...Object.keys(methods).map((method) => ({ name: method, rtype: "promise" })),
            ...(name === "App" ? calledBack : []),
          ],
        })),
        nativeCallback: async (
          _name: string,
          _method: string,
          { eventName }: { eventName: string },
          listener: (payload: unknown) => void,
        ) => {
          const id = String(++listeners);
          heard.set(id, { event: eventName, listener });
          return id;
        },
        nativePromise: async (name: string, method: string, options: Record<string, string>) =>
          plugins[name][method](options ?? {}),
      },
    });
  }, seed);
  await page.goto("/");
  if (firstRun) return void (await page.getByRole("heading", { name: "Boojy Notes" }).waitFor());
  // Home may draw before its notes are read.
  const read = page.locator(".sidebar-scroll [role='tree']").or(page.getByText("No notes yet"));
  await read.first().waitFor();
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

/** A file of the vault's as the stand-in disk holds it; null when there is none. */
export const vaultFileOnPhone = (page: Page, rel: string) =>
  page.evaluate((at) => {
    const data = (window as unknown as PhoneWindow).__phone.files.get(`vault/${at}`);
    return data === undefined ? null : atob(data);
  }, rel);

/** How many times the phone was told to buzz. */
export const holdsFelt = (page: Page) =>
  page.evaluate(() => (window as unknown as PhoneWindow).__phone.felt);

/** A file the app keeps for itself (`state/…`), read as JSON; null when there is none. */
export const keptOnPhone = (page: Page, path: string) =>
  page.evaluate((at) => {
    const data = (window as unknown as PhoneWindow).__phone.files.get(at);
    return data ? JSON.parse(atob(data)) : null;
  }, path);

export interface FakeAccount {
  id: string;
  email: string;
}

/**
 * Dropbox, made up: an app folder holding `folders` and `files` (path → text),
 * for whichever of `accounts` signed in last. `calls` is every request the app
 * made, so a test can say nothing was synced. Nothing leaves the machine.
 */
export async function fakeDropbox(
  page: Page,
  folders: string[] = [],
  files: Record<string, string> = {},
  edited: Record<string, string> = {},
) {
  const calls: string[] = [];
  /** Where a recursive listing looked, each time. */
  const listed: string[] = [];
  const held = new Map<string, Promise<void>>();
  let account: FakeAccount = { id: "dbid:alex", email: "alex@example.com" };
  let reachable = true;
  const entry = (tag: string, path: string) => ({
    ".tag": tag,
    name: path.split("/").pop(),
    path_display: path,
    path_lower: path.toLowerCase(),
  });
  const file = async (path: string, text: string) => ({
    ...entry("file", path),
    id: `id:${path}`,
    client_modified: edited[path.slice(1)],
    rev: "1",
    content_hash: await contentHash(new TextEncoder().encode(text)),
  });
  const under = async (root: string) => {
    listed.push(root);
    return Promise.all(
      Object.entries(files)
        .filter(([path]) => `/${path}`.startsWith(`${root}/`))
        .map(([path, text]) => file(`/${path}`, text)),
    );
  };
  await page.route(/dropbox(api)?\.com/, async (route) => {
    const url = new URL(route.request().url());
    const call = url.pathname.replace("/2/", "");
    calls.push(call);
    await held.get(call);
    if (!reachable) return route.abort("internetdisconnected");
    if (call === "files/list_folder/longpoll") return; // never answers: nothing changes
    const body = route.request().postData() ?? "";
    const arg = route.request().headers()["dropbox-api-arg"];
    if (call === "files/download") {
      const { path } = JSON.parse(arg);
      const text = files[path.slice(1)];
      return route.fulfill({
        body: text,
        headers: {
          "access-control-allow-origin": "*",
          "access-control-expose-headers": "Dropbox-API-Result",
          "Dropbox-API-Result": JSON.stringify(await file(path, text)),
        },
      });
    }
    const answers: Record<string, () => unknown> = {
      "/oauth2/token": () => ({
        access_token: "made-up",
        expires_in: 14_400,
        account_id: account.id,
        refresh_token: "made-up",
      }),
      "users/get_current_account": () => ({
        account_id: account.id,
        email: account.email,
        email_verified: true,
      }),
      "files/list_folder": async () => ({
        entries: JSON.parse(body).recursive
          ? await under(JSON.parse(body).path)
          : folders.map((f) => entry("folder", `/${f}`)),
        cursor: "made-up",
        has_more: false,
      }),
      "files/list_folder/continue": () => ({ entries: [], cursor: "made-up", has_more: false }),
      "files/create_folder_v2": () => ({ metadata: entry("folder", JSON.parse(body).path) }),
      "files/upload": () => ({
        ...entry("file", JSON.parse(arg).path),
        id: `id:${calls.length}`,
        rev: "1",
        content_hash: "made-up",
      }),
    };
    if (!answers[call]) return route.fulfill({ status: 400, json: { error_summary: call } });
    return route.fulfill({
      json: await answers[call](),
      headers: { "access-control-allow-origin": "*" },
    });
  });
  return {
    calls,
    listed,
    /** Leaves every `call` unanswered until the function it gives is called. */
    hold: (call: string) => {
      let release = () => {};
      held.set(call, new Promise((resolve) => (release = resolve)));
      return () => {
        held.delete(call);
        release();
      };
    },
    reach: (can: boolean) => {
      reachable = can;
    },
    /** The person signs in as `who` on the page the app has just opened, the `nth` it opened. */
    signIn: async (who: FakeAccount, nth = 1) => {
      account = who;
      const opened = await page.waitForFunction(
        (n) => (window as unknown as PhoneWindow).__phone.browsed[n - 1],
        nth,
      );
      const asked = new URL((await opened.jsonValue()) as string);
      await page.evaluate(
        (url) => (window as unknown as PhoneWindow).__phone.tell("appUrlOpen", { url }),
        `boojynotes://oauth?code=made-up&state=${asked.searchParams.get("state")}`,
      );
      return asked;
    },
  };
}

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
