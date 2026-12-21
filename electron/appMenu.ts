import {
  BrowserWindow,
  Menu,
  ipcMain,
  nativeImage,
  screen,
  shell,
  type MenuItemConstructorOptions,
  type NativeImage,
  type WebContents,
} from "electron";

/**
 * The application menu: every command the app has, with its shortcut, in
 * Apple's structure (icons only where Apple's own apps carry one).
 *
 * The menu does nothing itself. An item sends its id to the window
 * (`menu-command`), and the renderer runs the same function the key runs
 * (`useAppKeyboard`), so a command has one implementation whichever way it is
 * asked for. The renderer claims the keys it handles (preventDefault), so
 * whether macOS offers a shortcut to the page or to the menu first, it runs
 * once.
 *
 * The window says what is true (`menu-state`), and the menu is rebuilt from it
 * when it changes: what cannot act is greyed, the formats on the selection and
 * the line's kind carry a check, and the sidebar item says what it will do.
 */

export type MenuState = {
  /** A note is open, a blank draft included. */
  hasNote: boolean;
  /** The open note has a file: not a blank draft, which has none until its first keystroke. */
  hasFile: boolean;
  canUndo: boolean;
  canRedo: boolean;
  /** A text field outside the editor has focus, where Undo is the field's own. */
  textField: boolean;
  /** The inline formats on the selection (`bold`, `italic`, …). */
  formats: string[];
  /** The kind of the line the caret is in (`p`, `h2`, `bullet`, …), or null outside the editor. */
  kind: string | null;
  /** The selection's to-dos are all ticked (Check Off's check); null with none (greyed). */
  todosDone: boolean | null;
  /** The alignment of the table column the caret is in, or null outside a table cell. */
  align: string | null;
  sidebarVisible: boolean;
  /** The Markdown view is on, so View offers the formatted one back. */
  sourceView: boolean;
  /** A note to go back or forward to (the renderer's useNoteHistory). */
  canBack: boolean;
  canForward: boolean;
  /** A PDF is open and this is the note it was opened from: Link Page in Note names it. */
  linkPageTo: string | null;
  /** The open note's footnotes are not all at its bottom, in order (`footnotesAtBottom`). */
  footnotesToMove: boolean;
  /** Insert Footnote can act at the caret: a note's own text, not a field or a link. */
  canFootnote: boolean;
};

const INITIAL: MenuState = {
  hasNote: false,
  hasFile: false,
  canUndo: false,
  canRedo: false,
  textField: false,
  formats: [],
  kind: null,
  todosDone: null,
  align: null,
  sidebarVisible: true,
  sourceView: false,
  canBack: false,
  canForward: false,
  linkPageTo: null,
  footnotesToMove: false,
  canFootnote: false,
};

const isMac = process.platform === "darwin";

/**
 * An SF Symbol as a menu icon: rendered large and scaled to 16pt with a 2x
 * representation, since the symbol comes back as one bitmap at the size asked
 * for, and marked a template so macOS inks it for the theme and the
 * highlighted row. Only on a Mac; elsewhere no item has one.
 */
const icons = new Map<string, NativeImage | undefined>();
function icon(symbol: string): NativeImage | undefined {
  if (!isMac) return undefined;
  if (icons.has(symbol)) return icons.get(symbol);
  const big = nativeImage.createFromNamedImage(symbol, { pointSize: 30 });
  let out: NativeImage | undefined;
  if (!big.isEmpty()) {
    out = nativeImage.createEmpty();
    out.addRepresentation({ scaleFactor: 1, buffer: big.resize({ height: 16 }).toPNG() });
    out.addRepresentation({ scaleFactor: 2, buffer: big.resize({ height: 32 }).toPNG() });
    out.setTemplateImage(true);
  }
  icons.set(symbol, out);
  return out;
}

function template(state: MenuState, isDev: boolean, send: (id: string) => () => void) {
  const noteless = !state.hasNote;
  const fileless = !state.hasFile;
  const item = (
    id: string,
    label: string,
    accelerator?: string,
    extra: Partial<MenuItemConstructorOptions> = {},
  ): MenuItemConstructorOptions => ({ id, label, accelerator, click: send(id), ...extra });
  const note = (id: string, label: string, accelerator?: string, extra = {}) =>
    item(id, label, accelerator, { enabled: !noteless, ...extra });
  const file = (id: string, label: string, extra = {}) =>
    item(id, label, undefined, { enabled: !fileless, ...extra });
  // A format carries a check while the selection holds it, as Pages does,
  // rather than renaming itself to its opposite.
  const format = (id: string, label: string, accelerator: string, symbol?: string) =>
    note(id, label, accelerator, {
      type: "checkbox",
      checked: state.formats.includes(id),
      icon: symbol ? icon(symbol) : undefined,
    });
  // A line's kind carries a check on the kind the caret's line is, and the
  // Markdown that makes it from the keyboard underneath its name.
  const kind = (id: string, type: string, label: string, typed?: string, accelerator?: string) =>
    note(id, label, accelerator, {
      type: "checkbox",
      checked: state.kind === type,
      ...(isMac && typed ? { sublabel: `Type ${typed} and a space` } : {}),
    });

  const settings = item("settings", isMac ? "Settings…" : "Settings", "CmdOrCtrl+,");
  const checkUpdates = item("checkUpdates", "Check for Updates…");
  const website: MenuItemConstructorOptions = {
    label: "Boojy Notes Website",
    click: () => shell.openExternal("https://boojy.org/notes"),
  };

  return [
    ...(isMac
      ? [
          {
            label: "Boojy Notes",
            submenu: [
              { role: "about" },
              checkUpdates,
              { type: "separator" },
              settings,
              { type: "separator" },
              { role: "services" },
              { type: "separator" },
              { role: "hide" },
              { role: "hideOthers" },
              { role: "unhide" },
              { type: "separator" },
              { role: "quit" },
            ],
          } satisfies MenuItemConstructorOptions,
        ]
      : []),
    {
      label: "File",
      submenu: [
        item("newNote", "New Note", "CmdOrCtrl+N", { icon: icon("square.and.pencil") }),
        item("newFolder", "New Folder", "Shift+CmdOrCtrl+N", { icon: icon("folder.badge.plus") }),
        { type: "separator" },
        // The sidebar's storage-location menu, opened from the keyboard; a
        // new location is added in Settings.
        item("openVault", "Switch Storage Location…", "CmdOrCtrl+O"),
        // The notes the app deleted in the last 30 days, waiting to come back.
        item("recentlyDeleted", "Recently Deleted…"),
        { type: "separator" },
        // Notes save as they are typed; Save Point keeps the note as it is now
        // in its history, under the key every app taught for Save.
        item("savePoint", "Save Point", "CmdOrCtrl+S", { enabled: !fileless }),
        // ⌥⌘S on the Mac; elsewhere Ctrl+Alt+S is Go to Sidebar, so it has none.
        item("versionHistory", "Version History…", isMac ? "Alt+Cmd+S" : undefined, {
          enabled: !fileless,
        }),
        { type: "separator" },
        note("rename", "Rename…"),
        file("duplicate", "Duplicate", { accelerator: "Shift+CmdOrCtrl+D" }),
        note("copyText", "Copy Note", "Shift+CmdOrCtrl+C"),
        // The open note's Pin or Unpin (its ··· menu says which).
        note("pin", "Pin or Unpin", "Shift+CmdOrCtrl+P"),
        // A PDF open: its page's link put in the note it was opened from, at
        // the cursor there (the renderer's Link Page in Note).
        item(
          "linkPage",
          state.linkPageTo ? `Link Page in “${state.linkPageTo}”` : "Link Page in Note",
          "Alt+CmdOrCtrl+L",
          { enabled: !!state.linkPageTo },
        ),
        file("moveTo", "Move to…"),
        file("reveal", isMac ? "Show in Finder" : "Show in Folder"),
        { type: "separator" },
        file("trash", isMac ? "Move to Trash" : "Delete", { icon: icon("trash") }),
        { type: "separator" },
        // Elsewhere Settings closes the menu with Exit; Check for Updates and
        // the website live in Settings (its Updates section and footer).
        ...(isMac ? [{ role: "close" } as const] : [settings, { role: "quit" } as const]),
      ],
    },
    {
      label: "Edit",
      submenu: [
        // Not the `undo` role: that is the browser's own undo, which in the
        // editor would take back a keystroke behind the app's history. The
        // renderer runs the app's Undo, or the focused field's own.
        item("undo", "Undo", "CmdOrCtrl+Z", {
          enabled: state.textField || state.canUndo,
          icon: icon("arrow.uturn.backward"),
        }),
        item("redo", "Redo", isMac ? "Shift+Command+Z" : "Ctrl+Y", {
          enabled: state.textField || state.canRedo,
          icon: icon("arrow.uturn.forward"),
        }),
        { type: "separator" },
        { role: "cut", icon: icon("scissors") },
        { role: "copy" },
        { role: "paste" },
        { role: "selectAll" },
        // The selected blocks, or the caret's line: the grip menu's Duplicate.
        note("duplicateBlock", "Duplicate Block", "CmdOrCtrl+D"),
        { type: "separator" },
        {
          label: "Find",
          submenu: [
            note("find", "Find…", "CmdOrCtrl+F", { icon: icon("magnifyingglass") }),
            note("findNext", "Find Next", "CmdOrCtrl+G"),
            note("findPrevious", "Find Previous", "Shift+CmdOrCtrl+G"),
            note("replace", "Replace…"),
            { type: "separator" },
            item("search", "Search All Notes…", "CmdOrCtrl+P"),
          ],
        },
      ],
    },
    {
      label: "Format",
      submenu: [
        format("bold", "Bold", "CmdOrCtrl+B", "bold"),
        format("italic", "Italic", "CmdOrCtrl+I", "italic"),
        format("strikethrough", "Strikethrough", "Shift+CmdOrCtrl+S", "strikethrough"),
        format("highlight", "Highlight", "Shift+CmdOrCtrl+H", "highlighter"),
        format("code", "Code", "CmdOrCtrl+E"),
        note("link", "Add Link…", "CmdOrCtrl+K", {
          type: "checkbox",
          checked: state.formats.includes("link"),
          icon: icon("link"),
        }),
        // `[^n]` at the caret, its empty definition at the note's end.
        note("footnote", "Insert Footnote", undefined, { enabled: !noteless && state.canFootnote }),
        // Every footnote under the note's last line, in number order.
        note("moveFootnotes", "Move Footnotes to Bottom", undefined, {
          enabled: !noteless && state.footnotesToMove,
        }),
        { type: "separator" },
        // Cmd + a number applies a kind (never toggles it): 0 Text, 1–6 the
        // headings, 7–9 the lists. H4–H6 wait in a submenu, as in the `/` menu.
        kind("h1", "h1", "Heading 1", "#", "CmdOrCtrl+1"),
        kind("h2", "h2", "Heading 2", "##", "CmdOrCtrl+2"),
        kind("h3", "h3", "Heading 3", "###", "CmdOrCtrl+3"),
        {
          label: "More Headings",
          enabled: !noteless,
          submenu: [
            kind("h4", "h4", "Heading 4", "####", "CmdOrCtrl+4"),
            kind("h5", "h5", "Heading 5", "#####", "CmdOrCtrl+5"),
            kind("h6", "h6", "Heading 6", "######", "CmdOrCtrl+6"),
          ],
        },
        kind("body", "p", "Text", undefined, "CmdOrCtrl+0"),
        { type: "separator" },
        {
          label: "List",
          enabled: !noteless,
          submenu: [
            kind("numbered", "numbered", "Numbered List", "1.", "CmdOrCtrl+7"),
            kind("bullet", "bullet", "Bullet List", "-", "CmdOrCtrl+8"),
            kind("todo", "checkbox", "To-do List", "[]", "CmdOrCtrl+9"),
          ],
        },
        // Ticks the to-dos the selection runs through (`todoFlip`); the
        // editor answers the key itself, as it does Cmd+B.
        note("toggleTodo", "Check Off", "CmdOrCtrl+Enter", {
          type: "checkbox",
          enabled: state.todosDone !== null,
          checked: state.todosDone === true,
        }),
        kind("quote", "blockquote", "Quote", ">"),
        { type: "separator" },
        // A table column's alignment, with the caret in one of its cells: the
        // column's own is checked, as a line's kind is.
        {
          label: "Align",
          enabled: state.align !== null,
          submenu: [
            ["alignLeft", "Left", "L", "left"],
            ["alignCenter", "Centre", "E", "center"],
            ["alignRight", "Right", "R", "right"],
          ].map(([id, label, key, value]) =>
            item(id, label, `Shift+CmdOrCtrl+${key}`, {
              type: "checkbox",
              enabled: state.align !== null,
              checked: state.align === value,
            }),
          ),
        },
      ],
    },
    {
      label: "View",
      submenu: [
        // Says what it will do, as Finder's Show/Hide Sidebar does.
        item(
          "toggleSidebar",
          state.sidebarVisible ? "Hide Sidebar" : "Show Sidebar",
          "CmdOrCtrl+\\",
        ),
        // Moves the keyboard into the sidebar's tree; Escape there comes back.
        item("goToSidebar", "Go to Sidebar", isMac ? "Ctrl+Cmd+S" : "Ctrl+Alt+S"),
        // The notes opened, as a browser's Back and Forward. In View, not a
        // Go menu of their own: the Windows strip has room for four menus.
        item("back", "Back", isMac ? "Cmd+[" : "Alt+Left", { enabled: state.canBack }),
        item("forward", "Forward", isMac ? "Cmd+]" : "Alt+Right", { enabled: state.canForward }),
        { type: "separator" },
        // The note as its file, and back: says what it will do, as the
        // sidebar item does, because a view is switched where a format is
        // checked.
        note(
          "toggleSourceView",
          state.sourceView ? "Show Formatted" : "Show Markdown",
          "CmdOrCtrl+/",
        ),
        { type: "separator" },
        // The app's own interface size, never Chromium's page zoom (the UI
        // rule, "One zoom system"): these run the same step the keys do.
        item("bigger", "Zoom In", "CmdOrCtrl+Plus"),
        item("smaller", "Zoom Out", "CmdOrCtrl+-"),
        // Shift: Cmd+0 is Text (Typora's arrangement).
        item("actualSize", "Actual Size", "Shift+CmdOrCtrl+0"),
        { type: "separator" },
        // Reload is a developer's key: it drops the renderer, and with it up
        // to ~800 ms of typing still inside the text-commit and write
        // debounces (the quit flush never runs). Dev builds only.
        ...(isDev
          ? ([
              { role: "reload" },
              // Its own Shift+Cmd+R is a table column's Align Right.
              { role: "forceReload", accelerator: "Alt+Shift+CmdOrCtrl+R" },
              { role: "toggleDevTools" },
              { type: "separator" },
            ] as const)
          : []),
        { role: "togglefullscreen" },
      ],
    },
    // Mac only. Elsewhere Window held only what the window's own buttons do,
    // and Help one link, now in File: four names fit the narrowest sidebar's
    // strip. On the Mac, Window is where ⌘M lives and Help holds the menu search.
    ...(isMac
      ? [
          {
            label: "Window",
            submenu: [
              { role: "minimize" },
              { role: "zoom" },
              { type: "separator" },
              { role: "front" },
            ],
          },
          { role: "help", label: "Help", submenu: [website] },
        ]
      : []),
  ] as MenuItemConstructorOptions[];
}

export function buildAppMenu({
  isDev,
  getMainWindow,
}: {
  isDev: boolean;
  getMainWindow: () => BrowserWindow | null;
}) {
  const send = (id: string) => () => getMainWindow()?.webContents.send("menu-command", id);
  let current = "";
  const apply = (state: MenuState) => {
    // Rebuilt only when something it shows changed: the renderer reports on
    // every selection change, and most of those change nothing here.
    const key = JSON.stringify(state);
    if (key === current) return;
    current = key;
    Menu.setApplicationMenu(Menu.buildFromTemplate(template(state, isDev, send)));
  };
  apply(INITIAL);
  ipcMain.on("menu-state", (_event, state: Partial<MenuState>) => apply({ ...INITIAL, ...state }));

  // Windows and Linux: the window has no title bar, and the app's own strip
  // (WindowStrip) shows these menus' names; a click opens the real menu under
  // its name, so the strip and the keys can never disagree about an item.
  ipcMain.handle("menu-labels", () =>
    (Menu.getApplicationMenu()?.items ?? []).map((i) => i.label).filter(Boolean),
  );
  ipcMain.on(
    "popup-menu",
    (event, { label, x, y, titles }: { label: string; x: number; y: number; titles?: Title[] }) => {
      const window = BrowserWindow.fromWebContents(event.sender);
      if (!window) return;
      const title = titles?.find((t) => t.label === label);
      // The menu hangs as far under its name as the strip asked for this one.
      const drop = title ? y - title.bottom : 0;
      popupStripMenu(event.sender, window, label, x, y, titles ?? [], drop);
    },
  );
}

/** A name in the strip, in the window's viewport pixels. */
type Title = { label: string; left: number; top: number; right: number; bottom: number };

/** How often the pointer is looked at while a strip menu is open. */
const TRACK_MS = 40;

/**
 * Open the strip's menu `label` under its name. While it is open, the pointer
 * moving onto another name in the strip opens that menu instead, as a menu
 * bar does: a native menu takes the mouse while it is open, so the window
 * never hears the pointer cross the strip, and the main process watches it
 * (`TRACK_MS`). The strip is told which name is open (`menu-opened`) and when
 * none is (`menu-closed`).
 */
function popupStripMenu(
  sender: WebContents,
  window: BrowserWindow,
  label: string,
  x: number,
  y: number,
  titles: Title[],
  drop: number,
) {
  const menu = Menu.getApplicationMenu()?.items.find((i) => i.label === label)?.submenu;
  if (!menu) return;
  let next: Title | null = null;
  const track = setInterval(() => {
    if (window.isDestroyed() || next) return;
    const pointer = screen.getCursorScreenPoint();
    const content = window.getContentBounds();
    const px = pointer.x - content.x;
    const py = pointer.y - content.y;
    const over = titles.find((t) => px >= t.left && px < t.right && py >= t.top && py < t.bottom);
    if (!over || over.label === label) return;
    next = over;
    menu.closePopup(window);
  }, TRACK_MS);
  menu.popup({
    window,
    x: Math.round(x),
    y: Math.round(y),
    callback: () => {
      clearInterval(track);
      if (sender.isDestroyed()) return;
      if (!next || window.isDestroyed()) {
        sender.send("menu-closed", label);
        return;
      }
      sender.send("menu-opened", next.label);
      popupStripMenu(sender, window, next.label, next.left, next.bottom + drop, titles, drop);
    },
  });
}
