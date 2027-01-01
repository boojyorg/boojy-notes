import { app, dialog, ipcMain, shell } from "electron";
import path from "node:path";
import fs from "node:fs";
import { autoUpdater } from "electron-updater";
import { writeFileAtomic } from "./atomicWrite.js";
import { detectDropboxFolders } from "./dropboxFolders.js";
import { trafficLightsAt } from "./trafficLights.js";
import {
  forgetVault,
  isKnownVault,
  labelVault,
  rememberVault,
  same,
  unlabelVault,
  vaultEntries,
} from "./vaults.js";

const CONFIG_FILE = path.join(app.getPath("userData"), "config.json");
const SETTINGS_FILE = path.join(app.getPath("userData"), "settings.json");

// ─── Config (vault path) ───
// Both files are written atomically (temp file, fsync, rename): a config torn
// by a crash mid-write parses as nothing, and the next launch would open the
// default vault, which to the user reads as every note gone.

function loadConfig() {
  try {
    return JSON.parse(fs.readFileSync(CONFIG_FILE, "utf-8"));
  } catch {
    return {};
  }
}

function saveConfig(cfg) {
  writeFileAtomic(CONFIG_FILE, JSON.stringify(cfg, null, 2));
}

const defaultNotesDir = () => path.join(app.getPath("documents"), "Boojy", "Notes");

/**
 * Left by the Windows installer when it put the app where none was installed
 * (electron/installer.nsh). Uninstalling keeps userData, so after it this mark
 * is the only sign that the app was installed again.
 */
const INSTALL_MARK = path.join(app.getPath("userData"), "fresh-install");

/** Whether there was a mark; one that can't be taken away counts as none, or every start would be a first. */
function takeInstallMark() {
  if (!fs.existsSync(INSTALL_MARK)) return false;
  try {
    fs.rmSync(INSTALL_MARK);
    return true;
  } catch {
    return false;
  }
}

/** No copy of the app had run with this userData before this launch. */
let freshProfile = false;

/**
 * Whether this launch shows setup: the app's first on this machine, or its
 * first since it was installed again. An existing user's config gains
 * `setupDone` here. Notes in the default folder are not by themselves a user:
 * before `setupDone`, one who never chose a folder is known by the note index
 * every version has kept in userData. `setupDone: false` is setup begun and not
 * ended, which the next launch shows again. Called once at ready.
 */
function settleSetupState() {
  const cfg = loadConfig();
  const known =
    cfg.setupDone !== undefined ||
    !!cfg.notesDir ||
    fs.existsSync(path.join(app.getPath("userData"), "note-indexes"));
  freshProfile = !known;
  if (takeInstallMark() && known) {
    saveConfig({ ...cfg, setupDone: false });
    return true;
  }
  if (cfg.setupDone !== undefined) return !cfg.setupDone;
  const folderExists = fs.existsSync(defaultNotesDir());
  if (cfg.notesDir || (known && folderExists)) {
    saveConfig({ ...cfg, setupDone: true });
    return false;
  }
  if (folderExists) saveConfig({ ...cfg, setupDone: false });
  return true;
}

const isFirstRun = () => {
  const cfg = loadConfig();
  return cfg.setupDone === false || (!cfg.setupDone && !cfg.notesDir);
};

/**
 * The vault path. With no choice saved, the default vault under Documents is
 * the app's own to make, and it is made here the first time it is asked for,
 * once setup is done: on a first launch it is only named, so a user who
 * chooses another folder in setup is not left with an empty one in Documents
 * (the app opens a missing folder as empty until then). A vault the user
 * chose is never made: if it is missing (an unmounted volume, a folder moved
 * in Finder) the app opens it empty and every write refuses, rather than
 * quietly building an empty twin on the boot disk.
 */
function getNotesDir() {
  const cfg = loadConfig();
  if (cfg.notesDir) return cfg.notesDir;
  const fallback = defaultNotesDir();
  if (cfg.setupDone && !fs.existsSync(fallback)) {
    try {
      fs.mkdirSync(fallback, { recursive: true });
    } catch {
      /* reported by the first write, which refuses on a missing vault */
    }
  }
  return fallback;
}

/** Setup ended, by its button or by dismissal alike: the folder on screen is the folder. */
function completeSetup() {
  const cfg = loadConfig();
  if (!cfg.setupDone) saveConfig({ ...cfg, setupDone: true });
  return getNotesDir();
}

// ─── Settings ───

function loadSettings() {
  try {
    return JSON.parse(fs.readFileSync(SETTINGS_FILE, "utf-8"));
  } catch {
    return {};
  }
}

function saveSettings(settings) {
  writeFileAtomic(SETTINGS_FILE, JSON.stringify(settings, null, 2));
}

// ─── Auto-updater setup ───

autoUpdater.autoDownload = true;
autoUpdater.autoInstallOnAppQuit = true;

function sendUpdateStatus(status, getMainWindow) {
  if (getMainWindow()) getMainWindow().webContents.send("update-status", status);
}

function setupAutoUpdater(getMainWindow) {
  autoUpdater.on("checking-for-update", () => {
    sendUpdateStatus({ state: "checking" }, getMainWindow);
  });

  autoUpdater.on("update-available", (info) => {
    sendUpdateStatus({ state: "available", version: info.version }, getMainWindow);
  });

  autoUpdater.on("update-not-available", () => {
    sendUpdateStatus({ state: "up-to-date" }, getMainWindow);
  });

  autoUpdater.on("download-progress", (progress) => {
    sendUpdateStatus(
      { state: "downloading", percent: Math.round(progress.percent) },
      getMainWindow,
    );
  });

  autoUpdater.on("update-downloaded", (info) => {
    sendUpdateStatus({ state: "downloaded", version: info.version }, getMainWindow);
  });

  autoUpdater.on("error", (err) => {
    sendUpdateStatus({ state: "error", message: err?.message || "Update error" }, getMainWindow);
  });
}

// ─── Register IPC handlers ───

/** The vaults as Settings and the sidebar show them: named, A–Z. */
const listVaults = (current) => {
  const cfg = loadConfig();
  return vaultEntries(cfg.vaults, current, cfg.vaultLabels);
};

// The vault being left is remembered only if it is there: the default folder
// a first run never made is not a vault to come back to.
const keepIfPresent = (vaults, dir) => (fs.existsSync(dir) ? rememberVault(vaults, dir) : vaults);

/** The picker's words for a location to sync with Dropbox; a Mac shows only the message, the rest the title. */
const FOR_DROPBOX = `Choose a folder on this ${process.platform === "darwin" ? "Mac" : "computer"} to sync with Dropbox. A new, empty one is simplest.`;

/** What a location's Dropbox sync has to do with the list (electron/sync/syncIPC.ts); a test may have none. */
const NO_SYNC = { connectionOf: async () => null, forget: async () => {} };

function registerSettingsIPC(getMainWindow, restartWatcher, sync = NO_SYNC) {
  // Each with the Dropbox it syncs with, as it was last known; the window has
  // the open one's as it is now.
  const listed = (current) =>
    Promise.all(
      listVaults(current).map(async (v) => {
        const known = await sync.connectionOf(v.path).catch(() => null);
        if (!known) return { ...v, sync: null };
        const { folder, email, lastSynced } = known;
        return { ...v, sync: { dropbox: folder, account: email, lastSynced } };
      }),
    );
  // Dropbox's folders, looked for only when the user asks for Dropbox: finding
  // one opens and lists nothing, but Boojy's own in it may then be opened.
  let boojyFolders = [];
  ipcMain.handle("detect-dropbox", async () => {
    const found = await detectDropboxFolders();
    boojyFolders = found.flatMap(({ notesDir }) => notesDir ?? []);
    return boojyFolders;
  });
  // Since Electron 43 a dialog with no path opens in Downloads; open beside
  // the folder in use, so it is there to see and keep.
  const pickerStart = () => path.dirname(getNotesDir());

  ipcMain.handle("choose-notes-dir", async () => {
    const result = await dialog.showOpenDialog(getMainWindow(), {
      properties: ["openDirectory", "createDirectory"],
      title: "Choose Notes Folder",
      defaultPath: pickerStart(),
    });
    if (result.canceled || !result.filePaths[0]) return null;
    return openVault(result.filePaths[0]);
  });

  // The vault the window shows is config's `notesDir`; `vaults` remembers the
  // others (electron/vaults.ts). Opening one saves it as the vault and
  // restarts the watcher on it, as choosing a folder does.
  const openVault = (dir) => {
    const cfg = loadConfig();
    const known = keepIfPresent(cfg.vaults, cfg.notesDir || getNotesDir());
    saveConfig({ ...cfg, notesDir: dir, vaults: rememberVault(known, dir) });
    restartWatcher();
    return dir;
  };

  ipcMain.handle("list-vaults", () => listed(getNotesDir()));

  // Only a vault already in the list, or the Boojy folder this process found
  // in Dropbox's: the renderer never names a new path, which else comes from
  // the native picker alone. A missing one is refused, never made.
  ipcMain.handle("open-vault", (_event, dir) => {
    if (typeof dir !== "string") return null;
    if (!isKnownVault(loadConfig().vaults, dir) && !boojyFolders.includes(dir)) return null;
    if (!fs.existsSync(dir)) return null;
    return openVault(dir);
  });

  // Settings' Add location: the picker, then the list gains the folder. The
  // window then asks to open it (`open-vault`), its edits written first. Null
  // when the picker was left. One to sync with Dropbox (`forDropbox`) starts in
  // Documents: beside the folder in use may be inside Dropbox's own, which
  // can't be synced twice.
  ipcMain.handle("add-vault", async (_event, forDropbox) => {
    const result = await dialog.showOpenDialog(getMainWindow(), {
      properties: ["openDirectory", "createDirectory"],
      ...(forDropbox === true
        ? { title: FOR_DROPBOX, message: FOR_DROPBOX, defaultPath: app.getPath("documents") }
        : { title: "Add Storage Location", defaultPath: pickerStart() }),
    });
    if (result.canceled || !result.filePaths[0]) return null;
    const cfg = loadConfig();
    const current = getNotesDir();
    const known = keepIfPresent(cfg.vaults, current);
    const vaults = rememberVault(known, result.filePaths[0]);
    saveConfig({ ...cfg, vaults });
    // As the list spells it: a folder chosen again keeps its entry.
    const dir = vaults.find((v) => same(v, result.filePaths[0]));
    return { dir, vaults: await listed(current) };
  });

  // Show in Finder for any listed location, the open one included.
  ipcMain.handle("reveal-vault", (_event, dir) => {
    if (typeof dir !== "string" || !fs.existsSync(dir)) return;
    const listed = isKnownVault(loadConfig().vaults, dir) || same(dir, getNotesDir());
    if (!listed) return;
    shell.showItemInFolder(dir);
  });

  // Settings' Rename…: the vault's name in the app alone, kept in config
  // (`vaultLabels`). The folder on disk is never renamed. A listed vault only.
  ipcMain.handle("rename-vault", (_event, dir, name) => {
    const cfg = loadConfig();
    const current = getNotesDir();
    const ours = typeof dir === "string" && (isKnownVault(cfg.vaults, dir) || same(dir, current));
    if (ours) saveConfig({ ...cfg, vaultLabels: labelVault(cfg.vaultLabels, dir, name) });
    return listed(current);
  });

  // Settings' Remove location…: the folder and its notes are not touched. Its
  // Dropbox sign-in goes, so one added again starts afresh.
  ipcMain.handle("forget-vault", async (_event, dir) => {
    const cfg = loadConfig();
    const current = getNotesDir();
    if (typeof dir === "string") {
      saveConfig({
        ...cfg,
        vaults: forgetVault(cfg.vaults, dir, current),
        // The open vault is never forgotten, so it keeps its name too.
        vaultLabels: same(dir, current) ? cfg.vaultLabels : unlabelVault(cfg.vaultLabels, dir),
      });
      if (isKnownVault(cfg.vaults, dir) && !same(dir, current)) {
        await sync.forget(dir).catch((error) => console.error("[sync] not forgotten:", error));
      }
    }
    return listed(current);
  });

  // First-run setup (the renderer's SetupDialog): whether to show it, and
  // its end, which makes the default folder if that is still the choice. The
  // welcome shown again from Settings ends here too, with nothing to do.
  ipcMain.handle("get-setup-state", () => ({
    firstRun: isFirstRun(),
    fresh: freshProfile,
    folderExists: fs.existsSync(getNotesDir()),
  }));
  ipcMain.handle("complete-setup", () => {
    const waiting = !loadConfig().setupDone;
    const dir = completeSetup();
    if (waiting) restartWatcher();
    return dir;
  });

  ipcMain.on("set-window-title", (_, title) => {
    const win = getMainWindow();
    if (win && !win.isFullScreen()) win.setTitle(title);
  });

  // The interface size the window is drawn at, as a factor: the traffic
  // lights are the system's and do not scale, so they are moved to the middle
  // of the row they share at that size.
  ipcMain.on("set-chrome-scale", (_, scale) => {
    if (process.platform !== "darwin") return;
    getMainWindow()?.setWindowButtonPosition(trafficLightsAt(scale));
  });

  // Whether the window is in (macOS) full screen right now; main.js sends
  // `full-screen-changed` at every edge after this.
  ipcMain.handle("is-full-screen", () => getMainWindow()?.isFullScreen() ?? false);

  // ─── Auto-updater IPC ───

  ipcMain.handle("check-for-update", () => {
    autoUpdater.checkForUpdates().catch(() => {});
  });

  ipcMain.handle("install-update", () => {
    autoUpdater.quitAndInstall();
  });

  ipcMain.handle("set-auto-update", (_event, enabled) => {
    const settings = loadSettings();
    settings.autoUpdateEnabled = enabled;
    saveSettings(settings);
    return settings;
  });

  ipcMain.handle("get-auto-update", () => {
    const settings = loadSettings();
    return settings.autoUpdateEnabled !== false;
  });
}

/**
 * Check for updates on startup if enabled.
 */
function checkForUpdatesOnStartup() {
  if (!process.env.VITE_DEV_SERVER_URL) {
    const s = loadSettings();
    if (s.autoUpdateEnabled !== false) {
      autoUpdater.checkForUpdates().catch(() => {});
    }
  }
}

export {
  loadConfig,
  saveConfig,
  getNotesDir,
  settleSetupState,
  completeSetup,
  loadSettings,
  saveSettings,
  setupAutoUpdater,
  registerSettingsIPC,
  checkForUpdatesOnStartup,
};
