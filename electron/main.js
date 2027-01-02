// First: `pnpm dev` moves to its own userData before any module reads the path.
import "./devProfile.js";
import { app, BrowserWindow, protocol, net, nativeTheme, ipcMain, shell } from "electron";
import path from "node:path";
import { WINDOW_MIN_W, WINDOW_STRIP_H } from "../src/constants/layout.js";
import { fileURLToPath, pathToFileURL } from "node:url";
import { keepSeen, registerNoteFileIPC, vaultAttachment } from "./noteFileManager.js";
import { endAllSessions, onDeletedChanged, registerHistoryIPC } from "./history.js";
import { registerOSTrashIPC } from "./osTrash.js";
import { registerFolderIPC } from "./folders.js";
import {
  startWatcher,
  claimWrite,
  claimUnlink,
  unlinkDone,
  releaseUnlinkClaim,
  claimTree,
  closeWatcher,
} from "./fileWatcher.js";
import {
  getNotesDir,
  loadConfig,
  settleSetupState,
  setupAutoUpdater,
  registerSettingsIPC,
  checkForUpdatesOnStartup,
} from "./settingsManager.js";
import { trace, traceEnabled } from "./trace.js";
import { notePathsIn, openRequestQueue } from "./openRequests.js";
import { outsideAttachment, registerOutsideNoteIPC, resetOutsideNotes } from "./outsideNotes.js";
import { rememberVault } from "./vaults.js";
import { buildAppMenu } from "./appMenu.js";
import {
  applySpelling,
  onDictionaryReady,
  registerSpellingIPC,
  watchMenuSpelling,
} from "./spelling.js";
import { hideFullScreenTitle, setFullScreenTitle, showFullScreenTitle } from "./fullScreenTitle.js";
import { trafficLightsAt } from "./trafficLights.js";
import { registerSync } from "./sync/syncIPC";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// ─── Window ───

let mainWindow = null;
let isQuitting = false;

/**
 * The live window, or null once it is closed (Cmd+W keeps the app running on
 * macOS with no window). Every caller that sends to `webContents` checks the
 * answer; sending to a destroyed window throws inside the watcher's and the
 * updater's event handlers, which is an uncaught exception in the main process.
 */
function getMainWindow() {
  return mainWindow && !mainWindow.isDestroyed() ? mainWindow : null;
}

// Test-only. The real-Electron suite (`pnpm test:electron`) runs the app with
// its window hidden so routine runs don't take over the desktop; Playwright
// drives the renderer over CDP, which needs no OS focus. Timers must keep
// running at full speed while hidden, or the text-commit and write debounces
// the suite exists to exercise would stall behind Chromium's background
// throttling. Animation frames are another matter: a hidden window on Linux
// ticks none, so the harness shows the window on CI (e2e/electron/harness.ts).
// Never set outside the test harness.
const hiddenForTests = process.env.BOOJY_TEST_HIDDEN === "1";

const stripHash = (url) => url.split("#")[0];
const isMac = process.platform === "darwin";

// How long the window may wait for its first frame before it is shown anyway,
// so a renderer that never paints still leaves the user a window to see.
const FIRST_PAINT_CAP_MS = 3000;

function createWindow() {
  mainWindow = new BrowserWindow({
    // Shown on its first frame (below), never before: shown at once, it
    // stands empty in its background colour while the page loads.
    show: false,
    width: 1200,
    height: 800,
    // The narrowest sidebar beside the narrowest editor; see constants/layout.
    minWidth: WINDOW_MIN_W,
    minHeight: 400,
    title: "Boojy Notes",
    // macOS: no title bar, the lights inset in the sidebar header. Windows and
    // Linux: no title bar either; the app draws its own strip with the menu
    // (WindowStrip) and the system draws its window buttons over the strip's
    // right end (the overlay), recoloured to the theme by the renderer.
    titleBarStyle: isMac ? "hiddenInset" : "hidden",
    ...(isMac
      ? {}
      : { titleBarOverlay: { color: "#FFFFFF", symbolColor: "#14110F", height: WINDOW_STRIP_H } }),
    // The lights share the sidebar header row. Here for 100%; the window
    // reports its interface size once it has loaded and they follow the row
    // (`set-chrome-scale`, trafficLights.ts).
    trafficLightPosition: trafficLightsAt(1),
    // First-paint ground before React takes over. DAY's BG.darkest — light is
    // the default theme; a NIGHT user gets one brief light flash at launch
    // until the renderer can report its saved theme back (not wired up).
    backgroundColor: "#FCFCFC",
    // Windows and Linux draw the icon edge to edge; the Mac one sits on Apple's
    // grid with a margin and would show a fifth smaller on the taskbar.
    icon: path.join(__dirname, `../assets/boojy-notes-app-icon${isMac ? "" : "-full"}.png`),
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: true,
      preload: path.join(__dirname, "preload.js"),
      backgroundThrottling: !hiddenForTests,
    },
  });

  // The menu's names live in the app's own strip (WindowStrip); the native
  // bar under a hidden title bar would be a second copy. Its accelerators
  // stay live.
  if (!isMac) mainWindow.setMenuBarVisibility(false);

  // Hold the close (Cmd+W or quit) until the renderer flushes pending edits to
  // disk, so quitting right after typing can't lose the last keystrokes. The 2s
  // cap means a hung renderer can never trap the user in the app.
  let flushedBeforeClose = false;
  mainWindow.on("close", (e) => {
    if (flushedBeforeClose) return;
    e.preventDefault();
    const win = mainWindow;
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      ipcMain.removeListener("flush-before-close-done", finish);
      flushedBeforeClose = true;
      if (isQuitting) {
        app.quit();
      } else if (win && !win.isDestroyed()) {
        win.close();
      }
    };
    const timer = setTimeout(finish, 2000);
    ipcMain.once("flush-before-close-done", finish);
    win.webContents.send("app-will-close");
  });

  // A page loading afresh (a new window, a reload) reads its notes before it
  // can take a note opened from outside, and holds none from outside a
  // location that the last one opened (outsideNotes.ts).
  mainWindow.webContents.on("did-start-loading", () => {
    openRequests.reset();
    resetOutsideNotes();
    sync.leaveConnect();
  });

  mainWindow.on("closed", () => {
    mainWindow = null;
    // Closing the window ends every writing session (the edits flushed above).
    endAllSessions();
  });

  if (!hiddenForTests) {
    const win = mainWindow;
    const reveal = () => {
      if (!win.isDestroyed() && !win.isVisible()) win.show();
    };
    win.once("ready-to-show", reveal);
    setTimeout(reveal, FIRST_PAINT_CAP_MS);
  }

  // macOS full screen takes the traffic lights away, and with them the reason
  // for the inset that clears them (MAC_TRAFFIC_INSET in EditorChrome.jsx).
  // The window is the only thing that knows; it reports both edges and the
  // renderer's LayoutContext follows. `is-full-screen` answers the question
  // once at mount (settingsManager.js), for a renderer that loads already in
  // full screen (a reload, or a window restored to it).
  for (const [event, on] of [
    ["enter-full-screen", true],
    ["leave-full-screen", false],
  ]) {
    mainWindow.on(event, () => mainWindow?.webContents.send("full-screen-changed", on));
  }
  // The strip macOS slides down in full screen puts the window's title beside
  // the lights, never centred: there the window has no title and a centred
  // label of the app's own stands in (fullScreenTitle.ts).
  if (isMac) {
    mainWindow.on("enter-full-screen", () => {
      mainWindow?.setTitle("");
      if (mainWindow) showFullScreenTitle(mainWindow, mainWindow.webContents.getTitle());
    });
    mainWindow.on("leave-full-screen", () => {
      hideFullScreenTitle();
      mainWindow?.setTitle(mainWindow.webContents.getTitle());
    });
    mainWindow.on("page-title-updated", (e, title) => {
      if (!mainWindow?.isFullScreen()) return;
      e.preventDefault();
      setFullScreenTitle(title);
    });
  }

  // The renderer never opens windows and never navigates. An `http(s)` link
  // (the footer's boojy.org, a link block) goes to the system browser; a
  // `window.open` of anything else is dropped. Without the handler Electron
  // opened a second BrowserWindow with the preload attached. A navigation
  // to any URL but the page's own (a file dropped outside the editor's
  // handler navigates the window to that file) is refused; a reload of the
  // same URL, which dev-server HMR and the View menu use, is not.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
    return { action: "deny" };
  });
  const contents = mainWindow.webContents;
  contents.on("will-navigate", (event, url) => {
    if (stripHash(url) !== stripHash(contents.getURL())) event.preventDefault();
  });

  // Spell check follows the stored setting (electron/spelling.ts); it
  // belongs to the window, so a window made again after Cmd+W (the Dock
  // click's `activate`) gets it too.
  applySpelling(mainWindow.webContents.session);
  const stopDictionaryWatch = onDictionaryReady(contents.session, () => {
    if (!contents.isDestroyed()) contents.send("spelling-ready");
  });
  mainWindow.on("closed", stopDictionaryWatch);
  if (process.platform === "win32") mainWindow.on("closed", watchMenuSpelling(contents));

  // Boojy Notes scales its own UI (Cmd+Plus/Minus/0 → `boojy-ui-scale`); the
  // native controls never scale with Chromium's page zoom, so any page zoom
  // misaligns the traffic lights and the wordmark. Chromium persists page zoom
  // per origin, and the View menu once carried its zoom roles, so a profile
  // may still hold one: reset it on every load so 100% is the only baseline.
  mainWindow.webContents.on("dom-ready", () => {
    mainWindow?.webContents.setZoomLevel(0);
  });

  // Dev: load Vite dev server; Prod: load built files
  if (process.env.VITE_DEV_SERVER_URL) {
    // `pnpm dev:tweak` opens the dev window with the colour and spacing panels.
    mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL + (process.env.BOOJY_TWEAK ? "?tweak" : ""));
  } else {
    mainWindow.loadFile(path.join(__dirname, "../dist/index.html"));
  }
}

// ─── One copy at a time ───

// Two copies would each run a watcher and an index over the same files, both
// writing. A second launch tells the first (`second-instance`) and exits here,
// before any IPC, settings or vault work. `pnpm dev` skips the lock so it runs
// beside the installed app, with its own userData (`devProfile.ts`); on the
// same vault each sees the other's saves as outside edits.
if (!process.env.VITE_DEV_SERVER_URL && !app.requestSingleInstanceLock()) app.exit(0);

// Notes opened from outside the app (electron/openRequests.ts). macOS sends
// `open-file`, even before the app is ready; Windows and Linux pass the path
// to the launch, or to a second launch, which hands it over below.
const openRequests = openRequestQueue({
  send: (request) => {
    const win = getMainWindow();
    if (!win || win.isDestroyed()) return false;
    win.webContents.send("open-request", request);
    return true;
  },
  vaults: () => {
    const current = getNotesDir();
    return [current, ...rememberVault(loadConfig().vaults, current).filter((v) => v !== current)];
  },
});
app.on("open-file", (event, filePath) => {
  event.preventDefault();
  trace("M", "open-file", filePath);
  openRequests.add([filePath]);
  if (app.isReady() && !getMainWindow()) createWindow();
});
openRequests.add(notePathsIn(process.argv, process.cwd()));
ipcMain.handle("take-open-requests", () => openRequests.take());

app.on("second-instance", (_event, argv, workingDirectory) => {
  openRequests.add(notePathsIn(argv, workingDirectory));
  const win = getMainWindow();
  // macOS keeps running with no window after Cmd+W; a launch brings one back.
  if (!win) {
    if (app.isReady()) createWindow();
    return;
  }
  if (win.isMinimized()) win.restore();
  // A window still waiting for its first frame (or hidden for tests) is left to reveal itself.
  if (win.isVisible()) win.focus();
});

// ─── Register all IPC modules ───

const sync = registerSync(getMainWindow, () => {
  const { vaults } = loadConfig();
  return Array.isArray(vaults) ? vaults : [];
});

// The one place a storage location is opened: its watch, then its sync.
function restartWatcher() {
  startWatcher(getNotesDir, getMainWindow, sync.localChanged);
  void sync.open(getNotesDir());
}

registerNoteFileIPC(
  getMainWindow,
  getNotesDir,
  {
    // Told at the write, not when its event comes: the last save before a
    // quit has no watcher left to report it.
    claimWrite: (filePath, body) => {
      claimWrite(filePath, body);
      sync.localChanged();
    },
    claimUnlink,
    releaseUnlinkClaim,
    noteMoved: (from, to) => {
      const rel = (file) => path.relative(getNotesDir(), file).split(path.sep).join("/");
      void sync.noteMoved(rel(from), rel(to));
    },
  },
  sync.noteRestored,
);
registerHistoryIPC();
registerOutsideNoteIPC(getMainWindow);
// Recently Deleted re-reads its list when a note goes in or comes out.
onDeletedChanged(() => getMainWindow()?.webContents.send("deleted-notes-changed"));
// Diagnostic trace (electron/trace.js): the renderer asks once whether it is
// on, then sends its lines here to be stamped on the same clock as main's.
ipcMain.on("trace-enabled", (event) => {
  event.returnValue = traceEnabled;
});
ipcMain.on("trace", (_event, line) => trace("R", line));
// The editor's right-click Paste. A page cannot read the clipboard for a menu
// item; the web contents can paste into whatever it has focused, which fires
// the same paste event ⌘V does, so the renderer's own paste handler runs.
ipcMain.handle("paste", (event) => {
  event.sender.paste();
});
registerOSTrashIPC(getNotesDir, {
  suppressUnlink: claimUnlink,
  releaseUnlink: releaseUnlinkClaim,
  unlinkDone,
});
registerFolderIPC(
  getNotesDir,
  { suppressTree: claimTree, folderMoved: (from, to) => void sync.noteMoved(from, to) },
  (channel) => getMainWindow()?.webContents.send(channel),
);
registerSettingsIPC(getMainWindow, restartWatcher, sync);
registerSpellingIPC();
setupAutoUpdater(getMainWindow);

// ─── App lifecycle ───

app.whenReady().then(async () => {
  app.setName("Boojy Notes");
  // An existing user is settled before anything asks for the folder; a first
  // launch leaves the default folder unmade until setup ends.
  settleSetupState();
  trace("M", "start notesDir", getNotesDir());
  // No Dock icon either while hidden for tests, or launching would still pull
  // focus to the app on macOS.
  if (hiddenForTests) app.dock?.hide();
  // Native chrome (menus, dialogs, full screen's title strip) follows the
  // app's theme, which the renderer reports; until it does, the OS's.
  nativeTheme.themeSource = "system";
  ipcMain.on("set-native-theme", (_, mode) => {
    nativeTheme.themeSource = mode === "night" ? "dark" : mode === "day" ? "light" : "system";
  });

  // Attachments load as `boojy-att://vault/<encoded name>`
  // (`src/utils/attachmentUrl.js`): the name is the URL's path, never its host,
  // which Chromium refuses to hold a space in. Only a file inside the vault is
  // served, found as every handler finds one (`vaultAttachment`). A picture
  // beside a note opened from outside every location is
  // `boojy-att://outside/<encoded absolute path>`, served only from inside an
  // open outside note's folder, by real path (`outsideAttachment`).
  protocol.handle("boojy-att", (request) => {
    let relativePath;
    let host;
    try {
      const url = new URL(request.url);
      host = url.host;
      relativePath = decodeURIComponent(url.pathname.slice(1));
    } catch {
      return new Response("Bad request", { status: 400 });
    }
    const absPath =
      host === "outside"
        ? outsideAttachment(relativePath)
        : vaultAttachment(getNotesDir(), relativePath);
    if (!absPath) return new Response("Not found", { status: 404 });
    return net.fetch(pathToFileURL(absPath).toString());
  });

  // The application menu: every command with its shortcut (electron/appMenu.ts).
  buildAppMenu({ isDev: !!process.env.VITE_DEV_SERVER_URL, getMainWindow });
  // Windows and Linux: the window buttons are drawn over the strip's right
  // end; the renderer gives them its theme's ground and ink.
  ipcMain.on("set-title-bar-overlay", (_event, { color, symbolColor }) => {
    if (isMac || !mainWindow || mainWindow.isDestroyed()) return;
    try {
      mainWindow.setTitleBarOverlay({ color, symbolColor, height: WINDOW_STRIP_H });
    } catch {
      // A window manager that draws no overlay (some Linux desktops) has none to recolour.
    }
  });

  createWindow();

  restartWatcher();

  checkForUpdatesOnStartup();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

app.on("before-quit", () => {
  isQuitting = true;
  closeWatcher();
});

app.on("will-quit", () => {
  endAllSessions();
  keepSeen();
});
