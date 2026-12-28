/**
 * UI icons — Lucide, wrapped so call sites keep their existing names and props.
 *
 * House rules:
 *   size 16    inline list glyphs: folder rows, search results, menu items
 *   size 18    navigation tier: New note / Search action glyphs (explicit at
 *              call sites) and standalone controls — panel toggle, note
 *              actions ··· (ICON_CONTROL)
 *   stroke 1.5 editor/content icons — Lucide's default 2 reads busy at 16px
 *              among prose in a writing app
 *   stroke 2   navigation chrome (ICON_STROKE_NAV): the heavier stroke
 *              balances the nav icons against their 14px labels
 *
 * Everything here inherits `currentColor`, so colour comes from the themed text
 * colour of the parent. Brand marks (the Notes wordmark) are image assets, not icons.
 */
import {
  Pin as LuPin,
  PinOff as LuPinOff,
  ChevronsDownUp as LuChevronsDownUp,
  ChevronsUpDown as LuChevronsUpDown,
  ALargeSmall as LuALargeSmall,
  ArrowDownAZ as LuArrowDownAZ,
  Asterisk as LuAsterisk,
  ArrowDownToLine as LuArrowDownToLine,
  ArrowLeft as LuArrowLeft,
  ArrowLeftToLine as LuArrowLeftToLine,
  ArrowRight as LuArrowRight,
  ArrowUpRight as LuArrowUpRight,
  ArrowRightLeft as LuArrowRightLeft,
  ArrowRightToLine as LuArrowRightToLine,
  ArrowUpDown as LuArrowUpDown,
  ArrowUpToLine as LuArrowUpToLine,
  Binary as LuBinary,
  Bold as LuBold,
  BookPlus as LuBookPlus,
  Braces as LuBraces,
  Calendar as LuCalendar,
  Check as LuCheck,
  ChevronDown as LuChevronDown,
  ChevronLeft as LuChevronLeft,
  ChevronRight as LuChevronRight,
  CircleAlert as LuCircleAlert,
  CircleDashed as LuCircleDashed,
  Clipboard as LuClipboard,
  ClipboardPaste as LuClipboardPaste,
  Clock as LuClock,
  Cloud as LuCloud,
  CloudAlert as LuCloudAlert,
  CloudDownload as LuCloudDownload,
  CloudOff as LuCloudOff,
  CloudSync as LuCloudSync,
  Code as LuCode,
  CodeXml as LuCodeXml,
  Columns3 as LuColumns3,
  Copy as LuCopy,
  ExternalLink as LuExternalLink,
  File as LuFile,
  FileArchive as LuFileArchive,
  FileExclamationPoint as LuFileExclamationPoint,
  FileImage as LuFileImage,
  FileMusic as LuFileMusic,
  FileSpreadsheet as LuFileSpreadsheet,
  FileSymlink as LuFileSymlink,
  FileText as LuFileText,
  FileVideoCamera as LuFileVideoCamera,
  FileX as LuFileX,
  Folder as LuFolder,
  FolderInput as LuFolderInput,
  FolderOpen as LuFolderOpen,
  FolderPlus as LuFolderPlus,
  FolderSearch as LuFolderSearch,
  FolderX as LuFolderX,
  Forward as LuForward,
  GripHorizontal as LuGripHorizontal,
  GripVertical as LuGripVertical,
  Heading as LuHeading,
  Heading1 as LuHeading1,
  Heading2 as LuHeading2,
  Heading3 as LuHeading3,
  Heading4 as LuHeading4,
  Heading5 as LuHeading5,
  Heading6 as LuHeading6,
  Highlighter as LuHighlighter,
  History as LuHistory,
  Image as LuImage,
  ImageOff as LuImageOff,
  Info as LuInfo,
  MessageSquareText as LuMessageSquareText,
  Italic as LuItalic,
  LayoutList as LuLayoutList,
  Link as LuLink,
  List as LuList,
  ListOrdered as LuListOrdered,
  ListPlus as LuListPlus,
  Maximize2 as LuMaximize2,
  Minus as LuMinus,
  Monitor as LuMonitor,
  Moon as LuMoon,
  MoreHorizontal as LuMoreHorizontal,
  PanelLeft as LuPanelLeft,
  Paperclip as LuPaperclip,
  Pencil as LuPencil,
  Plus as LuPlus,
  Presentation as LuPresentation,
  Redo2 as LuRedo2,
  RefreshCw as LuRefreshCw,
  Repeat2 as LuRepeat2,
  RotateCcw as LuRotateCcw,
  Scissors as LuScissors,
  Search as LuSearch,
  Settings as LuSettings,
  Sigma as LuSigma,
  SquareCheck as LuSquareCheck,
  SquareCode as LuSquareCode,
  SquarePen as LuSquarePen,
  SquarePlus as LuSquarePlus,
  Strikethrough as LuStrikethrough,
  Sun as LuSun,
  Table as LuTable,
  TableProperties as LuTableProperties,
  Tags as LuTags,
  TextAlignCenter as LuTextAlignCenter,
  TextAlignEnd as LuTextAlignEnd,
  TextAlignStart as LuTextAlignStart,
  TextQuote as LuTextQuote,
  Trash as LuTrash,
  TriangleAlert as LuTriangleAlert,
  Type as LuType,
  Undo2 as LuUndo2,
  Unlink as LuUnlink,
  Workflow as LuWorkflow,
  X as LuX,
  BookOpen as LuBookOpen,
  Bookmark as LuBookmark,
  Briefcase as LuBriefcase,
  CalendarDays as LuCalendarDays,
  Camera as LuCamera,
  Car as LuCar,
  Dumbbell as LuDumbbell,
  Gift as LuGift,
  GraduationCap as LuGraduationCap,
  Heart as LuHeart,
  House as LuHouse,
  Leaf as LuLeaf,
  Lightbulb as LuLightbulb,
  ListChecks as LuListChecks,
  MapPin as LuMapPin,
  Music as LuMusic,
  Palette as LuPalette,
  Plane as LuPlane,
  ShoppingCart as LuShoppingCart,
  Smartphone as LuSmartphone,
  Star as LuStar,
  Utensils as LuUtensils,
  Wallet as LuWallet,
  Wrench as LuWrench,
} from "lucide-react";

const ICON_INLINE = 16;
const ICON_CONTROL = 18;
const ICON_STROKE = 1.5;
const ICON_STROKE_NAV = 2;
/** A folder's icons in their picker: chosen by eye, so a touch bolder than in a row. */
export const ICON_STROKE_PICKER = 2.25;

const base = { strokeWidth: ICON_STROKE };
/** Sidebar navigation icons run one step heavier than content icons. */
const navBase = { strokeWidth: ICON_STROKE_NAV };

/** A Lucide glyph at the navigation stroke, `size` defaulting to the list tier. */
const navIcon =
  (Glyph, defaultSize = ICON_INLINE) =>
  ({ size = defaultSize }) => <Glyph {...navBase} size={size} />;
/** The same at the content stroke. */
const contentIcon =
  (Glyph) =>
  ({ size = ICON_INLINE }) => <Glyph {...base} size={size} />;

// ── Disclosure ────────────────────────────────────────────────────────────
export const ChevronDownIcon = contentIcon(LuChevronDown);
export const ChevronRightIcon = contentIcon(LuChevronRight);
/** Onward: the step after this one. */
export const ArrowRightIcon = contentIcon(LuArrowRight);
export const ChevronLeftIcon = contentIcon(LuChevronLeft);
/** A section's fold control (Properties): chrome, so the navigation stroke. */
export const FoldChevronIcon = navIcon(LuChevronDown);

// ── Tree items ────────────────────────────────────────────────────────────
/** The icons a folder can be given, by the name the vault keeps (`utils/folderStyles.ts`). */
const FOLDER_GLYPHS = {
  house: LuHouse,
  briefcase: LuBriefcase,
  "graduation-cap": LuGraduationCap,
  "book-open": LuBookOpen,
  "file-text": LuFileText,
  heart: LuHeart,
  star: LuStar,
  lightbulb: LuLightbulb,
  bookmark: LuBookmark,
  "calendar-days": LuCalendarDays,
  "list-checks": LuListChecks,
  utensils: LuUtensils,
  "shopping-cart": LuShoppingCart,
  wallet: LuWallet,
  plane: LuPlane,
  car: LuCar,
  "map-pin": LuMapPin,
  dumbbell: LuDumbbell,
  leaf: LuLeaf,
  music: LuMusic,
  camera: LuCamera,
  wrench: LuWrench,
  gift: LuGift,
};
/** `name`: the icon the folder was given; none, or one not known here, is the folder itself. */
export const FolderIcon = ({
  name = "",
  open = false,
  color = "currentColor",
  size: sz = ICON_INLINE,
  strokeWidth = ICON_STROKE_NAV,
}) => {
  const given = Object.hasOwn(FOLDER_GLYPHS, name) ? FOLDER_GLYPHS[name] : null;
  const Cmp = given ?? (open ? LuFolderOpen : LuFolder);
  return <Cmp strokeWidth={strokeWidth} size={sz} color={color} />;
};

/** A file that is not a note: the kind its extension names (`utils/otherFiles.ts`). */
const OTHER_FILE_GLYPHS = {
  image: LuFileImage,
  audio: LuFileMusic,
  video: LuFileVideoCamera,
  slides: LuPresentation,
  sheet: LuFileSpreadsheet,
  archive: LuFileArchive,
  file: LuFile,
};
export const OtherFileIcon = ({ kind = "file", size = ICON_INLINE }) => {
  const Cmp = OTHER_FILE_GLYPHS[kind] ?? LuFile;
  return <Cmp {...navBase} size={size} />;
};
/** The attachment store's row: what notes embed, not one of the user's folders. */
export const AttachmentsIcon = navIcon(LuPaperclip);

// ── Vaults ────────────────────────────────────────────────────────────────
/** A vault in the vault menu: a folder, a cloud when it syncs, crossed when missing. */
export const VaultIcon = ({ cloud = false, missing = false, size = ICON_INLINE }) => {
  const Cmp = missing ? LuFolderX : cloud ? LuCloud : LuFolder;
  return <Cmp {...navBase} size={size} />;
};
/** An attachment a note links to that is not in the vault: a picture or a file. */
export const MissingAttachmentIcon = ({ image = false, size = ICON_INLINE }) => {
  const Cmp = image ? LuImageOff : LuFileX;
  return <Cmp {...navBase} size={size} />;
};
/** A note whose text a sync service keeps online until it is opened. */
export const OffloadedIcon = navIcon(LuCloudDownload);
/** A note whose file the app cannot open as text (not UTF-8, too large, or unreadable). */
export const UnreadableIcon = navIcon(LuFileExclamationPoint);
/** The phone's sync, after its folder's name on Home: no Dropbox, then its four states. */
export const SyncingIcon = navIcon(LuCloudSync);
export const SyncOfflineIcon = navIcon(LuCloudOff);
export const SyncProblemIcon = navIcon(LuCloudAlert);
// Sync now, in Home's menu on the phone: it turns while a pass runs (.sync-turning).
export const RefreshIcon = navIcon(LuRefreshCw);
/** Show in Finder, for a vault or a file. */
export const RevealIcon = navIcon(LuFolderSearch);
/** Switch to: one storage location for another. */
export const SwitchIcon = navIcon(LuArrowRightLeft);

// ── Actions ───────────────────────────────────────────────────────────────
export const SearchIcon = navIcon(LuSearch);
export const NewNoteIcon = navIcon(LuSquarePen);
export const NewFolderIcon = navIcon(LuFolderPlus);
/** A viewed PDF's page column: small pages beside their lines. */
export const PageColumnIcon = navIcon(LuLayoutList, ICON_CONTROL);
/** The Notes row's Sort control: one glyph whatever the mode, since
 *  the row is hidden at rest and the menu is what says which mode is on. */
export const SortIcon = navIcon(LuArrowUpDown);
/** Menu tick — the chosen sort mode's mark; nav stroke like every menu glyph. */
export const CheckIcon = navIcon(LuCheck);
/** The sort menu's item glyphs: a clock for Most recent, A→Z for Alphabetical. */
export const ClockIcon = navIcon(LuClock);
export const SortAlphaIcon = navIcon(LuArrowDownAZ);
/** Block drag handle — content tier: 16px, stroke 1.5, dots FILLED. Lucide draws
 *  the six dots as r=1 stroked rings, which at 16px read as soft grey smudges;
 *  filling them gives crisp ~2.3px discs. */
export const GripVerticalIcon = ({ size = ICON_INLINE }) => (
  <LuGripVertical {...base} size={size} fill="currentColor" />
);
/** Its sideways twin, for a table column's grip. */
export const GripHorizontalIcon = ({ size = ICON_INLINE }) => (
  <LuGripHorizontal {...base} size={size} fill="currentColor" />
);
/** `nav` takes the navigation stroke: a standalone control (the table's add boxes). */
export const PlusIcon = ({ size = ICON_INLINE, nav = false }) => (
  <LuPlus {...(nav ? navBase : base)} size={size} />
);
/** Its pair, for a stepper (Settings → Interface size). */
export const MinusIcon = contentIcon(LuMinus);
/** The table cell menu's insert glyphs: the direction is the meaning (nav stroke, as
 *  every context-menu glyph). */
export const ArrowUpToLineIcon = navIcon(LuArrowUpToLine);
export const ArrowDownToLineIcon = navIcon(LuArrowDownToLine);
export const ArrowLeftToLineIcon = navIcon(LuArrowLeftToLine);
/** The phone's bar above the keyboard: history, the heading, list and more-blocks rows, text styles. */
export const UndoIcon = navIcon(LuUndo2, 20);
export const RedoIcon = navIcon(LuRedo2, 20);
export const HeadingIcon = navIcon(LuHeading, 20);
/** The list row's opener: Bullet's own glyph would stand twice, outside the row and in it. */
export const ListsIcon = navIcon(LuListPlus, 20);
/** Shift+Tab and Tab, drawn as the Tab key draws them. */
export const OutdentIcon = navIcon(LuArrowLeftToLine, 20);
export const IndentIcon = navIcon(LuArrowRightToLine, 20);
export const TextStyleIcon = navIcon(LuALargeSmall, 22);
export const MoreBlocksIcon = navIcon(LuSquarePlus, 20);
/** The phone's way back from a note to Home. */
export const BackIcon = navIcon(LuChevronLeft, 22);
/** Back and Forward through the notes opened: arrows, never the folder's chevrons. */
export const HistoryBackIcon = navIcon(LuArrowLeft, ICON_CONTROL);
export const HistoryForwardIcon = navIcon(LuArrowRight, ICON_CONTROL);
export const ArrowRightToLineIcon = navIcon(LuArrowRightToLine);
/** Context-menu action glyphs — nav stroke: 1.5 reads too light beside the
 *  12.5px menu labels. Also Recently Deleted's row. */
export const TrashIcon = navIcon(LuTrash);
/** Restore a version (Version History, Recently Deleted), and an image's Original size. */
export const RestoreIcon = navIcon(LuRotateCcw);
/** Version History: the ··· item, the list's header and the past-version pill. */
export const HistoryIcon = navIcon(LuHistory);
export const PencilIcon = navIcon(LuPencil);
/** Icon and colour, in a folder's menu. */
export const PaletteIcon = navIcon(LuPalette);
export const InfoIcon = navIcon(LuInfo);
export const CopyIcon = navIcon(LuCopy);
/** Copy to the clipboard (a note's or blocks' Copy); Duplicate keeps the two sheets. */
export const ClipboardIcon = navIcon(LuClipboard);
export const TurnIntoIcon = navIcon(LuRepeat2);
/** Move to new note…, in the block menu. */
export const MoveToNoteIcon = navIcon(LuFileSymlink);
/** A callout's fold sign in the block menu (Make foldable, Always open): its
 *  rows' stroke, as Copy's and Delete's. */
export const FoldIcon = navIcon(LuChevronsDownUp);
export const UnfoldIcon = navIcon(LuChevronsUpDown);
/** Tidy table: lines a table's columns up. */
export const TidyTableIcon = navIcon(LuColumns3);
/** A table column's alignment: the three text-align glyphs. */
export const AlignStartIcon = navIcon(LuTextAlignStart);
export const AlignCenterIcon = navIcon(LuTextAlignCenter);
export const AlignEndIcon = navIcon(LuTextAlignEnd);
/** An image's full-size view: the hover bar's glyph (content stroke) and the
 *  menu's (`nav`, like every context-menu glyph). */
export const ExpandIcon = ({ size = ICON_INLINE, nav = false }) => (
  <LuMaximize2 {...(nav ? navBase : base)} size={size} />
);
/** The editor's right-click menu: Cut, Paste, Open link, Remove link. */
export const CutIcon = navIcon(LuScissors);
export const PasteIcon = navIcon(LuClipboardPaste);
/** Add to dictionary: a book taking a word. */
export const AddToDictionaryIcon = navIcon(LuBookPlus);
export const OpenLinkIcon = navIcon(LuExternalLink);
export const OpenNoteIcon = navIcon(LuFileText);
export const UnlinkIcon = navIcon(LuUnlink);
/** Insert footnote: the printed footnote mark. */
export const FootnoteIcon = navIcon(LuAsterisk);
/** The link picker's address row. */
export const LinkIcon = navIcon(LuLink);
/** An embed's open arrow: a control, so at the controls' stroke. */
export const EmbedOpenIcon = navIcon(LuArrowUpRight);
/** Move to…: a folder with an arrow going in, beside the menu's Pencil and Copy. */
export const MoveToIcon = navIcon(LuFolderInput);
/** Pin and Unpin, in a note's menu. */
export const PinIcon = navIcon(LuPin);
export const PinOffIcon = navIcon(LuPinOff);
// ── Settings and setup ────────────────────────────────────────────────────
/** The three appearance pills: content stroke at 16px, beside 14px labels. */
export const SunIcon = contentIcon(LuSun);
export const MoonIcon = contentIcon(LuMoon);
export const MonitorIcon = contentIcon(LuMonitor);
/** Before `Change folder…` and `Choose folder…`: another step follows the button. */
export const FolderOpenIcon = contentIcon(LuFolderOpen);
/** A dialog's close, in a chrome button: navigation stroke like the other controls. */
export const CloseIcon = navIcon(LuX, ICON_CONTROL);
/** The × beside a property's list item or tag: drawn, so it centres on the line as a glyph can't. */
export const RemoveItemIcon = navIcon(LuX, 13);
/** The phone itself, and a warning beside a choice: large on setup's pages, so the content stroke. */
export const PhoneIcon = contentIcon(LuSmartphone);
export const WarningIcon = contentIcon(LuTriangleAlert);
export const SettingsIcon = navIcon(LuSettings);

// ── Standalone controls (ICON_CONTROL) ────────────────────────────────────
export const SidebarToggleIcon = navIcon(LuPanelLeft, ICON_CONTROL);
export const MoreHorizontalIcon = navIcon(LuMoreHorizontal, ICON_CONTROL);

// ── The Markdown view ─────────────────────────────────────────────────────
/** Show Markdown, and the lit corner control while the Markdown view is on.
 *  `</>` rather than `< >`, which is inline code's glyph in the toolbar. */
export const SourceViewIcon = navIcon(LuCodeXml, ICON_CONTROL);
/** Show Formatted: the glyph names what the item gives you back. */
export const FormattedViewIcon = navIcon(LuType);

// ── Slash menu ────────────────────────────────────────────────────────────
// One glyph per block type, keyed by the `icon` name in SLASH_COMMANDS. These
// replaced a column of unicode characters ("H1", "\u2610", "\u25A6", "\u2293") set in
// bordered 24px chips — the characters rendered differently on every platform and
// the chips read as a stack of buttons. Bare glyph, inherits the row's colour.
const SLASH_GLYPHS = {
  type: LuType,
  "heading-1": LuHeading1,
  "heading-2": LuHeading2,
  "heading-3": LuHeading3,
  "heading-4": LuHeading4,
  "heading-5": LuHeading5,
  "heading-6": LuHeading6,
  list: LuList,
  "list-ordered": LuListOrdered,
  "square-check": LuSquareCheck,
  sigma: LuSigma,
  workflow: LuWorkflow,
  table: LuTable,
  image: LuImage,
  // A block of code, boxed `<>`: the plain `<>` is inline code (FORMAT_GLYPHS).
  code: LuSquareCode,
  "text-quote": LuTextQuote,
  minus: LuMinus,
  info: LuInfo,
  // A callout in general, not the Info type's circled i.
  callout: LuMessageSquareText,
  paperclip: LuPaperclip,
  link: LuLink,
  properties: LuTableProperties,
  footnote: LuAsterisk,
};

/**
 * Navigation stroke, not content: the row's glyph is the block's identity beside a
 * 13px/500 label and a mono hint, and at 1.5 it reads thin against both. Same
 * tier as the sidebar's chrome, same 16px as its rows.
 */
export const SlashCommandIcon = ({ name, size = ICON_INLINE }) => {
  const Glyph = SLASH_GLYPHS[name];
  return Glyph ? <Glyph {...navBase} size={size} /> : null;
};

// ── Properties ────────────────────────────────────────────────────────────
// A property's type, beside its name, as Obsidian draws it: what the value is,
// read from how it is written, or the meaning its name fixes (tags, aliases).
const PROPERTY_GLYPHS = {
  text: LuTextAlignStart,
  list: LuList,
  number: LuBinary,
  checkbox: LuSquareCheck,
  date: LuCalendar,
  datetime: LuClock,
  tags: LuTags,
  aliases: LuForward,
  untyped: LuCircleDashed,
  nested: LuBraces,
};
export const PropertyTypeIcon = ({ type, size = 14 }) => {
  const Glyph = PROPERTY_GLYPHS[type] ?? LuCircleDashed;
  return <Glyph {...navBase} size={size} />;
};

// ── Formatting toolbar ────────────────────────────────────────────────────
// One glyph per inline format, keyed by the format name `applyFormat` takes,
// never styled text glyphs (a bold "B"), which read as a different family.
const FORMAT_GLYPHS = {
  bold: LuBold,
  italic: LuItalic,
  strikethrough: LuStrikethrough,
  highlight: LuHighlighter,
  code: LuCode,
  link: LuLink,
};

/**
 * Heavier than the navigation stroke: these glyphs stand alone in a pill with
 * no label beside them, and at 2 the B and I read faint against the accent.
 * The one stroke tier above nav,
 * for this toolbar only.
 */
const ICON_STROKE_TOOLBAR = 2.5;
export const FormatIcon = ({ name, size = ICON_INLINE }) => {
  const Glyph = FORMAT_GLYPHS[name];
  return Glyph ? <Glyph strokeWidth={ICON_STROKE_TOOLBAR} size={size} /> : null;
};

// ── Notifications ─────────────────────────────────────────────────────────
// One glyph per toast, keyed by the name `useToast` carries: the kind's own
// mark, or the one the message asks for (a trashed note says Trash, which is
// more use than a tick). Content stroke at 16px: a toast is a line of prose
// with a mark beside it, not a control.
const TOAST_GLYPHS = {
  check: LuCheck,
  history: LuHistory,
  trash: LuTrash,
  info: LuInfo,
  warning: LuTriangleAlert,
  error: LuCircleAlert,
};

export const ToastIcon = ({ name, size = ICON_INLINE }) => {
  const Glyph = TOAST_GLYPHS[name];
  return Glyph ? <Glyph {...base} size={size} /> : null;
};
