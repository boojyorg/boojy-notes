/**
 * First-run setup (2026-09-17). A launch with no config and no default folder
 * shows one dialog over the empty app; every way out saves the choice on
 * screen, never shows it again, and lands in the draft note the app already
 * opened, with nothing written until the first keystroke. The default folder
 * is only named until setup ends, so a user who picks another folder is not
 * left with an empty one in Documents. An existing user, config or not, never
 * sees it: the flag is written silently on that launch. Notes alone are not an
 * existing user, and a reinstall the Windows installer marked is welcomed again.
 */
import fs from "node:fs";
import path from "node:path";
import { expect, type Page, test } from "@playwright/test";
import {
  SETTLE_MS,
  type AppHandle,
  appGround,
  dropboxSays,
  launchApp,
  sleep,
  waitForFile,
} from "./harness";

/** The welcome's two ways on; each button also says what it takes. */
const LOCAL = /^Use on this (Mac|computer)/;
const DROPBOX = /^Sync with Dropbox/;

const config = (userData: string) =>
  JSON.parse(fs.readFileSync(path.join(userData, "config.json"), "utf-8"));

/** Polled: the caret is placed a frame after the dialog closes. */
const caretInBody = (page: Page) =>
  expect
    .poll(() =>
      page.evaluate(() => {
        const node = window.getSelection()?.anchorNode;
        const el =
          node?.nodeType === Node.TEXT_NODE ? node.parentElement : (node as Element | null);
        return el?.closest("[data-block-type]")
          ? "body"
          : document.activeElement?.getAttribute("aria-label");
      }),
    )
    .toBe("body");

test("a fresh install shows setup; Use on this Mac or computer makes the default folder and puts the caret in the name", async () => {
  const h = await launchApp({}, { firstRun: true });
  try {
    const dialog = h.page.getByRole("dialog", { name: "Welcome to Boojy Notes" });
    await expect(dialog).toBeVisible();
    // Named, not made: nothing under Documents yet.
    expect(fs.existsSync(path.join(h.documents, "Boojy"))).toBe(false);
    await expect(dialog.getByTestId("notes-folder-path")).toHaveText(/Boojy[\\/]Notes$/);
    // A folder that does not exist yet is not a control.
    await expect(dialog.getByRole("button", { name: /Show in Finder|Show in folder/ })).toHaveCount(
      0,
    );
    await expect(dialog.getByRole("radio")).toHaveCount(0);

    await dialog.getByRole("button", { name: LOCAL }).click();
    await expect(dialog).toHaveCount(0);
    await expect.poll(() => fs.existsSync(h.vault.dir)).toBe(true);
    expect(config(h.userData).setupDone).toBe(true);
    // Nothing written by ending setup: the draft waits for a keystroke.
    expect(fs.readdirSync(h.vault.dir).filter((f) => f.endsWith(".md"))).toEqual([]);

    // The caret is in the note's name; Enter is into its text.
    await expect(h.page.getByRole("textbox", { name: "Note title" })).toBeFocused();
    await h.page.keyboard.press("Enter");
    await caretInBody(h.page);
    await h.page.keyboard.type("Hello");
    await waitForFile(h.vault.file("New note.md"), (t) => t.includes("Hello"));
    await sleep(SETTLE_MS);
    // A one-block note is written without a trailing newline, as every note is.
    expect(h.vault.read("New note.md")).toMatch(/^Hello\n?$/);

    // Never again.
    await h.restart();
    await expect(h.page.getByRole("dialog", { name: "Welcome to Boojy Notes" })).toHaveCount(0);
    expect(h.pageErrors).toEqual([]);
  } finally {
    await h.close();
  }
});

for (const way of ["escape", "close"] as const) {
  test(`Dismiss setup (${way}): accept defaults, create no file and leave the caret in the name`, async () => {
    const h = await launchApp({}, { firstRun: true });
    try {
      const dialog = h.page.getByRole("dialog", { name: "Welcome to Boojy Notes" });
      await expect(dialog).toBeVisible();
      await h.page.getByTestId("setup-scrim").click({ position: { x: 5, y: 5 } });
      await expect(dialog).toBeVisible();
      if (way === "escape") await h.page.keyboard.press("Escape");
      else await dialog.getByRole("button", { name: "Close" }).click();
      await expect(dialog).toHaveCount(0);

      await expect.poll(() => fs.existsSync(h.vault.dir)).toBe(true);
      expect(config(h.userData).setupDone).toBe(true);
      await sleep(SETTLE_MS);
      expect(fs.readdirSync(h.vault.dir).filter((f) => f.endsWith(".md"))).toEqual([]);
      await expect(h.page.getByRole("textbox", { name: "Note title" })).toBeFocused();

      await h.restart();
      await expect(h.page.getByRole("dialog", { name: "Welcome to Boojy Notes" })).toHaveCount(0);
      expect(h.pageErrors).toEqual([]);
    } finally {
      await h.close();
    }
  });
}

test("choosing an existing Markdown folder in setup switches to it live and leaves Documents alone", async () => {
  const h = await launchApp({}, { firstRun: true });
  try {
    const chosen = path.join(h.documents, "..", "Existing");
    fs.mkdirSync(chosen, { recursive: true });
    fs.writeFileSync(path.join(chosen, "Old note.md"), "From before.\n");
    // The folder picker is the OS's; answer it from the main process.
    await h.app.evaluate(({ dialog }, dir) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [dir] });
    }, chosen);

    const dialog = h.page.getByRole("dialog", { name: "Welcome to Boojy Notes" });
    await dialog.getByRole("button", { name: "Change notes folder" }).click();
    await expect(dialog.getByTestId("notes-folder-path")).toHaveText(/Existing$/);
    // The app behind the scrim already shows the folder's notes, and the
    // path is a control now that the folder exists.
    await expect(h.page.getByRole("treeitem").filter({ hasText: "Old note" })).toBeVisible();
    await expect(
      dialog.getByRole("button", { name: /Show in Finder|Show in folder/ }),
    ).toBeVisible();

    await dialog.getByRole("button", { name: LOCAL }).click();
    await expect(dialog).toHaveCount(0);
    await sleep(SETTLE_MS);
    expect(fs.existsSync(path.join(h.documents, "Boojy"))).toBe(false);
    // The default folder was never made, so it is not a vault to list.
    expect(config(h.userData)).toEqual({ notesDir: chosen, setupDone: true, vaults: [chosen] });
    expect(h.pageErrors).toEqual([]);
  } finally {
    await h.close();
  }
});

test("cancelling the picker in setup changes nothing", async () => {
  const h = await launchApp({}, { firstRun: true });
  try {
    await h.app.evaluate(({ dialog }) => {
      dialog.showOpenDialog = async () => ({ canceled: true, filePaths: [] });
    });
    const dialog = h.page.getByRole("dialog", { name: "Welcome to Boojy Notes" });
    await dialog.getByRole("button", { name: "Change notes folder" }).click();
    await expect(dialog).toBeVisible();
    await expect(dialog.getByTestId("notes-folder-path")).toHaveText(/Boojy[\\/]Notes$/);
    // Still only named: a path that isn't there is no control.
    await expect(dialog.getByRole("button", { name: /Show in Finder|Show in folder/ })).toHaveCount(
      0,
    );
    expect(fs.existsSync(path.join(h.documents, "Boojy"))).toBe(false);
    expect(h.pageErrors).toEqual([]);
  } finally {
    await h.close();
  }
});

/** A Dropbox folder beside Documents, with the folder the phone syncs unless told otherwise. */
function dropboxFolder(h: AppHandle, name: string, inside = ["Apps", "Boojy Notes"]) {
  const dir = path.join(h.root, name, ...inside);
  fs.mkdirSync(dir, { recursive: true });
  return { root: path.join(h.root, name), dir };
}

const dropboxStep = async (h: AppHandle) => {
  await h.page.getByRole("button", { name: DROPBOX }).click();
  return h.page.getByRole("dialog", { name: "Sync with Dropbox" });
};
const configFile = (h: AppHandle) => path.join(h.userData, "config.json");

test("Sync with Dropbox offers each account's folder; one press uses it, and nothing before that", async () => {
  const h = await launchApp({}, { firstRun: true });
  try {
    const mine = dropboxFolder(h, "Dropbox (Personal)");
    const work = dropboxFolder(h, "Dropbox (Acme)");
    fs.writeFileSync(path.join(mine.dir, "From the phone.md"), "Hello from the phone.\n");
    dropboxSays(h, { personal: mine.root, business: work.root });

    const step = await dropboxStep(h);
    const folders = step.getByTestId("dropbox-use-folder");
    await expect(folders).toHaveCount(2);
    await expect(folders.nth(0)).toContainText("Dropbox (Personal)");
    await expect(folders.nth(1)).toContainText("Dropbox (Acme)");
    await sleep(SETTLE_MS);
    expect(fs.existsSync(configFile(h))).toBe(false);
    expect(fs.existsSync(path.join(h.documents, "Boojy"))).toBe(false);

    // Back, and in again: it looks again and still chooses nothing.
    await step.getByRole("button", { name: "Back" }).click();
    const welcome = h.page.getByRole("dialog", { name: "Welcome to Boojy Notes" });
    await expect(welcome.getByTestId("notes-folder-path")).toHaveText(/Boojy[\\/]Notes$/);
    await dropboxStep(h);

    await folders.nth(0).click();
    await expect(step).toHaveCount(0);
    await expect(h.page.getByRole("treeitem").filter({ hasText: "From the phone" })).toBeVisible();
    await expect(h.page.getByRole("textbox", { name: "Note title" })).toBeFocused();
    expect(fs.existsSync(path.join(h.documents, "Boojy"))).toBe(false);
    expect(config(h.userData)).toEqual({ notesDir: mine.dir, setupDone: true, vaults: [mine.dir] });
    expect(fs.readdirSync(mine.dir).filter((f) => f.endsWith(".md"))).toEqual([
      "From the phone.md",
    ]);
    expect(fs.readdirSync(work.dir)).toEqual([]);
    expect(h.pageErrors).toEqual([]);
  } finally {
    await h.close();
  }
});

test("on a slow machine the caret waits for the chosen folder's draft, and typing starts it", async () => {
  const h = await launchApp({}, { firstRun: true });
  try {
    const { root, dir } = dropboxFolder(h, "Dropbox");
    fs.writeFileSync(path.join(dir, "From the phone.md"), "Hello from the phone.\n");
    dropboxSays(h, { personal: root });
    const guide = await dropboxStep(h);
    const use = guide.getByTestId("dropbox-use-folder");
    await expect(use).toBeVisible();
    // Slowed, setup ends before the draft that replaces the empty app's is drawn.
    const cdp = await h.page.context().newCDPSession(h.page);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 20 });
    await use.click();
    await expect(guide).toHaveCount(0);
    await expect(h.page.getByRole("textbox", { name: "Note title" })).toBeFocused();
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });

    await h.page.keyboard.press("Enter");
    await h.page.keyboard.type("Hello");
    await waitForFile(path.join(dir, "New note.md"), (t) => t.includes("Hello"));
    expect(fs.readFileSync(path.join(dir, "From the phone.md"), "utf-8")).toBe(
      "Hello from the phone.\n",
    );
    expect(h.pageErrors).toEqual([]);
  } finally {
    await h.close();
  }
});

for (const how of ["start", "dismiss"] as const) {
  test(`a place taken while setup is being saved is kept (${how})`, async () => {
    const h = await launchApp({}, { firstRun: true });
    try {
      // Saving is held until `release`, so the user acts in the middle of it.
      await h.app.evaluate(({ ipcMain }) => {
        type Handler = (...args: unknown[]) => unknown;
        const handlers = (ipcMain as unknown as { _invokeHandlers: Map<string, Handler> })
          ._invokeHandlers;
        const save = handlers.get("complete-setup") as Handler;
        handlers.set("complete-setup", async (...args) => {
          await new Promise<void>((release) => {
            (globalThis as unknown as { release: () => void }).release = release;
          });
          return save(...args);
        });
      });
      const dialog = h.page.getByRole("dialog", { name: "Welcome to Boojy Notes" });
      await expect(dialog).toBeVisible();
      if (how === "start") await dialog.getByRole("button", { name: LOCAL }).click();
      else await h.page.keyboard.press("Escape");
      await expect(dialog).toHaveCount(0);

      // The other place each time: the name after a choice, the body after a dismissal.
      const name = h.page.getByRole("textbox", { name: "Note title" });
      const body = h.page.locator("[data-editor] [data-block-type]").first();
      await (how === "start" ? name : body).click();
      await h.app.evaluate(() => (globalThis as unknown as { release: () => void }).release());
      await expect.poll(() => fs.existsSync(h.vault.dir)).toBe(true);
      // The answer, then the frame the caret would have been moved in.
      await h.page.evaluate(async () => {
        await window.electronAPI?.getSetupState();
        for (let i = 0; i < 3; i++) await new Promise((r) => requestAnimationFrame(r));
      });
      if (how === "start") await expect(name).toBeFocused();
      else await caretInBody(h.page);
      expect(h.pageErrors).toEqual([]);
    } finally {
      await h.close();
    }
  });
}

test("Escape on the Dropbox step is Back, and the keyboard alone uses the folder", async () => {
  const h = await launchApp({}, { firstRun: true });
  try {
    const { root, dir } = dropboxFolder(h, "Dropbox");
    dropboxSays(h, { personal: root });
    const step = await dropboxStep(h);
    await expect(step.getByTestId("dropbox-use-folder")).toBeFocused();
    await h.page.keyboard.press("Escape");
    await expect(step).toHaveCount(0);
    await expect(h.page.getByRole("button", { name: DROPBOX })).toBeFocused();
    expect(fs.existsSync(configFile(h))).toBe(false);

    await h.page.keyboard.press("Enter");
    await expect(step.getByTestId("dropbox-use-folder")).toBeFocused();
    await h.page.keyboard.press("Enter");
    await expect(step).toHaveCount(0);
    await expect.poll(() => config(h.userData).notesDir).toBe(dir);
    expect(h.pageErrors).toEqual([]);
  } finally {
    await h.close();
  }
});

test("a Dropbox on the computer changes nothing until it is asked for, at any start", async () => {
  const h = await launchApp({}, { firstRun: true });
  try {
    const { root } = dropboxFolder(h, "Dropbox");
    dropboxSays(h, { personal: root });
    await h.page.getByRole("button", { name: LOCAL }).click();
    await expect.poll(() => fs.existsSync(h.vault.dir)).toBe(true);
    await h.restart();
    await sleep(SETTLE_MS);
    expect(config(h.userData)).toEqual({ setupDone: true });
    await expect(h.page.getByTestId("vault-label")).toHaveText("Notes");
    expect(h.pageErrors).toEqual([]);
  } finally {
    await h.close();
  }
});

test("× on the Dropbox step starts on this device, in the default folder", async () => {
  const h = await launchApp({}, { firstRun: true });
  try {
    const { root } = dropboxFolder(h, "Dropbox");
    dropboxSays(h, { personal: root });
    const guide = await dropboxStep(h);
    await guide.getByRole("button", { name: "Close" }).click();
    await expect(guide).toHaveCount(0);
    await expect.poll(() => fs.existsSync(h.vault.dir)).toBe(true);
    expect(config(h.userData)).toEqual({ setupDone: true });
    await expect(h.page.getByRole("textbox", { name: "Note title" })).toBeFocused();
  } finally {
    await h.close();
  }
});

test("a fresh install follows the system's appearance, and still does after a restart", async () => {
  const h = await launchApp({}, { firstRun: true });
  try {
    const follows = async () => {
      await h.page.emulateMedia({ colorScheme: "dark" });
      await expect.poll(() => appGround(h.page)).toBe("rgb(28, 28, 28)");
      await h.page.emulateMedia({ colorScheme: "light" });
      await expect.poll(() => appGround(h.page)).toBe("rgb(252, 252, 252)");
    };
    await h.page.getByRole("dialog", { name: "Welcome to Boojy Notes" }).waitFor();
    await follows();
    await h.page.keyboard.press("Escape");
    await h.restart();
    await follows();
  } finally {
    await h.close();
  }
});

/** What a copy of the app that has run leaves in userData. */
const ranBefore = (userData: string) =>
  fs.mkdirSync(path.join(userData, "note-indexes"), { recursive: true });
/** Looked for on the window there is now: a restart makes another. */
const welcome = (h: AppHandle) => h.page.getByRole("dialog", { name: "Welcome to Boojy Notes" });

test("a new install that finds old default notes welcomes, shows them and keeps them", async () => {
  const h = await launchApp(
    { "Mine.md": "Kept.\n" },
    { firstRun: true, defaultFolderExists: true },
  );
  try {
    await expect(welcome(h)).toBeVisible();
    await expect(h.page.getByRole("treeitem").filter({ hasText: "Mine" })).toBeVisible();
    await expect(
      welcome(h).getByRole("button", { name: /Show in Finder|Show in folder/ }),
    ).toBeVisible();
    // Quit without choosing: asked again.
    await h.restart();
    await welcome(h).getByRole("button", { name: LOCAL }).click();
    await expect(welcome(h)).toHaveCount(0);
    await expect.poll(() => config(h.userData)).toEqual({ setupDone: true });
    await h.restart();
    await expect(h.page.getByRole("treeitem").filter({ hasText: "Mine" })).toBeVisible();
    await expect(welcome(h)).toHaveCount(0);
    expect(h.vault.read("Mine.md")).toBe("Kept.\n");
    expect(h.pageErrors).toEqual([]);
  } finally {
    await h.close();
  }
});

test("a reinstall (the Windows installer's mark) welcomes once, with the folder, theme and notes as they were", async () => {
  const h = await launchApp({ "Mine.md": "Kept.\n" }, { otherVaults: { Other: {} } });
  try {
    const before = config(h.userData);
    await h.page.evaluate(() =>
      localStorage.setItem("boojy-theme", JSON.stringify({ themeMode: "night" })),
    );
    await h.quit();
    fs.writeFileSync(path.join(h.userData, "fresh-install"), "");
    await h.restart();
    await expect(welcome(h)).toBeVisible();
    await expect(welcome(h).getByTestId("notes-folder-path")).toHaveText(/vault$/);
    await expect.poll(() => appGround(h.page)).toBe("rgb(28, 28, 28)");
    await welcome(h).getByRole("button", { name: LOCAL }).click();
    await expect.poll(() => config(h.userData)).toEqual(before);

    await h.restart();
    await expect(h.page.getByRole("treeitem").filter({ hasText: "Mine" })).toBeVisible();
    await expect(welcome(h)).toHaveCount(0);
    expect(h.vault.read("Mine.md")).toBe("Kept.\n");
    expect(h.pageErrors).toEqual([]);
  } finally {
    await h.close();
  }
});

test("Settings shows the welcome again, and leaving it changes nothing", async () => {
  const h = await launchApp({ "Mine.md": "Kept.\n" });
  try {
    await h.openNote("Mine");
    const before = config(h.userData);
    await h.page.getByTestId("sidebar-settings-row").click();
    await h.page.getByTestId("settings-locations").click();
    await h.page.getByRole("button", { name: "Show welcome screen" }).click();
    await expect(welcome(h)).toBeVisible();
    await expect(h.page.getByRole("dialog", { name: "Settings" })).toHaveCount(0);
    await h.page.keyboard.press("Escape");
    await expect(welcome(h)).toHaveCount(0);
    await sleep(SETTLE_MS);
    // The open note stays open, and its name never takes the next key.
    await expect(h.page.getByRole("textbox", { name: "Note title" })).not.toBeFocused();
    expect(config(h.userData)).toEqual(before);
    expect(await appGround(h.page)).toBe("rgb(252, 252, 252)");
    expect(h.vault.list()).toEqual(["Mine.md"]);
    await h.restart();
    await expect(welcome(h)).toHaveCount(0);
    expect(h.pageErrors).toEqual([]);
  } finally {
    await h.close();
  }
});

test("an existing user who never chose a folder is settled silently and keeps Light", async () => {
  const h = await launchApp(
    { "Mine.md": "Kept.\n" },
    { firstRun: true, defaultFolderExists: true, prepareUserData: ranBefore },
  );
  try {
    await expect(h.page.getByRole("dialog", { name: "Welcome to Boojy Notes" })).toHaveCount(0);
    await expect(h.page.getByRole("treeitem").filter({ hasText: "Mine" })).toBeVisible();
    expect(config(h.userData)).toEqual({ setupDone: true });
    expect(await appGround(h.page)).toBe("rgb(252, 252, 252)");
    expect(h.pageErrors).toEqual([]);
  } finally {
    await h.close();
  }
});

test("a configured user never sees setup and keeps every setting", async () => {
  const h = await launchApp(
    { "Mine.md": "Kept.\n" },
    {
      prepare: () => {},
    },
  );
  try {
    // The harness writes a config with the vault, as every existing user has.
    await expect(h.page.getByRole("dialog", { name: "Welcome to Boojy Notes" })).toHaveCount(0);
    expect(config(h.userData)).toEqual({ notesDir: h.vault.dir, setupDone: true });
    await expect(h.page.getByRole("treeitem").filter({ hasText: "Mine" })).toBeVisible();
  } finally {
    await h.close();
  }
});
