import { type Ref, useEffect, useRef, useState } from "react";
import { useTheme } from "../hooks/useTheme";
import { NOTES_FOLDER_TITLE, USE_DROPBOX } from "../constants/setupCopy";
import { NAV_BAR_H, STATUS_BAR_H } from "../utils/uiScale";
import {
  ArrowRightIcon,
  ChevronRightIcon,
  FolderIcon,
  PhoneIcon,
  WarningIcon,
} from "../components/Icons";
import ConfirmDialog from "../components/ConfirmDialog";
import { Lockup } from "../components/Wordmark";
import { SmallButton } from "../components/settings/SettingsPrimitives";
import {
  FolderAccess,
  type FolderAccessPlugin,
  folderLabel,
  type PickedFolder,
  treesOverlap,
} from "./folderFiles";
import { PAGE_PADDING } from "./pageParts";
import { Chosen, DropboxGlyph, quietButton, STEP_TOP, Step, StepButton } from "./stepParts";

/**
 * A phone's button: the desktop's shape at a finger's size, as wide as its
 * words, centred, a step under what it follows (not pinned to the foot: the
 * page reads as one group).
 */
const TOUCH_BUTTON = {
  height: 48,
  marginTop: 36,
  padding: "0 28px",
  fontSize: 16,
  borderRadius: 12,
  alignSelf: "center",
};
/** A first-run page's heading, centred. */
const HEADING = {
  margin: "0 0 10px",
  fontSize: 26,
  lineHeight: "32px",
  fontWeight: 600,
  textAlign: "center",
} as const;
/** A button's words with a glyph after them. */
const withArrow = (label: string) => (
  <span style={{ display: "inline-flex", alignItems: "center", gap: 10 }}>
    {label}
    <ArrowRightIcon size={18} />
  </span>
);

/**
 * The page all of these stand on: the app's ground, clear of Android's bars.
 * With `head`, what is on it clears the status bar itself (a `Step`, the welcome).
 */
function Page({
  children,
  head = false,
  ref,
}: {
  children: React.ReactNode;
  head?: boolean;
  ref?: Ref<HTMLDivElement>;
}) {
  const { theme } = useTheme();
  return (
    <div
      ref={ref}
      style={{
        position: "fixed",
        inset: 0,
        boxSizing: "border-box",
        display: "flex",
        flexDirection: "column",
        // The button at the foot stands clear of the edge, where a thumb rests.
        padding: head
          ? PAGE_PADDING
          : `calc(${STATUS_BAR_H} + 32px) 24px calc(${NAV_BAR_H} + 64px)`,
        background: theme.BG.standard,
        color: theme.TEXT.primary,
        fontSize: 16,
        lineHeight: "24px",
        overflowY: "auto",
      }}
    >
      {children}
    </div>
  );
}

const Title = ({ children }: { children: React.ReactNode }) => (
  <h1 style={{ margin: "0 0 12px", fontSize: 24, lineHeight: "30px", fontWeight: 600 }}>
    {children}
  </h1>
);

type NotTaken = "refused" | "taken";

/**
 * Asks Android for a folder; null when the picker was left, `refused` for one
 * not on the phone, `taken` for one another storage location keeps its notes
 * in, or one inside or around it (`taken`, by tree): two locations over the
 * same files would each sync and delete the other's. Its grant is the other location's, so it is kept.
 */
async function pickFolder(
  access: FolderAccessPlugin,
  initial?: string,
  taken: string[] = [],
): Promise<PickedFolder | NotTaken | null> {
  const got = await access.pick(initial ? { initial } : {});
  if (got.refused) return "refused";
  if (!got.picked || !got.tree || !got.root) return null;
  const tree = got.tree;
  return taken.some((t) => treesOverlap(t, tree)) ? "taken" : { tree, root: got.root };
}

const WHY_NOT: Record<NotTaken, string> = {
  refused: "Choose a folder on this phone.",
  taken: "Another storage location keeps its notes there. Choose a different folder.",
};

/** Asked before the app's own storage is taken: the answer that can lose the notes. */
const KEEP_IN_APP = {
  title: "Keep notes inside the app?",
  message:
    "They won't be in a folder you can open, and uninstalling Boojy Notes deletes them from this phone.",
  confirmLabel: "Keep inside app",
};

/** What setup came to: the folder, null for the app's own storage, and whether to connect Dropbox next. */
export interface SetupAnswer {
  folder: PickedFolder | null;
  dropbox: boolean;
}

type SetupPage = "welcome" | "folder" | "retry";

/** One of the welcome's two ways on: what it is, and what it takes. */
function Choice({
  icon,
  label,
  detail,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  detail: string;
  onClick: () => void;
}) {
  const { theme } = useTheme();
  return (
    <button
      type="button"
      className="press"
      onClick={onClick}
      style={{
        display: "flex",
        alignItems: "center",
        gap: 14,
        width: "100%",
        minHeight: 84,
        boxSizing: "border-box",
        padding: "10px 12px 10px 18px",
        border: `1px solid ${theme.button.border}`,
        borderRadius: 16,
        background: theme.BG.elevated,
        color: theme.TEXT.primary,
        font: "inherit",
        textAlign: "left",
      }}
    >
      <span style={{ display: "flex", flexShrink: 0, color: theme.ACCENT.text }}>{icon}</span>
      <span style={{ flexGrow: 1, minWidth: 0 }}>
        <span style={{ display: "block", fontSize: 17, lineHeight: 24 / 17, fontWeight: 600 }}>
          {label}
        </span>{" "}
        <span
          style={{
            display: "block",
            fontSize: 14,
            lineHeight: 20 / 14,
            color: theme.TEXT.secondary,
          }}
        >
          {detail}
        </span>
      </span>
      <span style={{ display: "flex", flexShrink: 0, marginLeft: -8, color: theme.TEXT.muted }}>
        <ChevronRightIcon size={20} />
      </span>
    </button>
  );
}

/**
 * First launch on the phone: the welcome with its two choices, then the notes
 * folder (`Documents/<folderName>` unless another is chosen), whichever was
 * chosen: Dropbox syncs a folder on the phone, so there must be one. "Use this
 * folder" passes through Android's own folder screen once (an app cannot take
 * a shared folder unasked); a folder already granted goes straight on. Dropbox
 * itself is connected afterwards, over Home (`startConnect.ts`).
 *
 * Keeping the notes inside the app loses them on uninstall, so it is never
 * offered beside the folder. It stands on a page of its own, reached once
 * Android's screen was left or a folder refused (nobody is held at setup),
 * and asks once more.
 */
export function PhoneSetup({
  folderName,
  granted = null,
  taken: inUse = [],
  onDone,
  access = FolderAccess,
}: {
  folderName: string;
  /** The folders other storage locations keep their notes in: never this one's. */
  taken?: string[];
  /** A folder this install already holds (a setup cut short after its choice). */
  granted?: PickedFolder | null;
  onDone: (answer: SetupAnswer) => void;
  access?: FolderAccessPlugin;
}) {
  const { theme } = useTheme();
  const { TEXT } = theme;
  const pageRef = useRef<HTMLDivElement>(null);
  const [page, setPage] = useState<SetupPage>("welcome");
  const [dropbox, setDropbox] = useState(false);
  const [chosen, setChosen] = useState<PickedFolder | null>(granted);
  const [refused, setRefused] = useState<NotTaken | null>(null);
  const [askInApp, setAskInApp] = useState(false);

  const back = () => {
    if (askInApp) setAskInApp(false);
    else setPage(page === "retry" ? "folder" : "welcome");
  };
  // Android's Back: a step back, and out of the app from the first page.
  const onBack = useRef<(leave: () => void) => void>(() => {});
  onBack.current = (leave) => (page === "welcome" ? leave() : back());
  useEffect(() => {
    let remove: (() => void) | undefined;
    let gone = false;
    import("@capacitor/app").then(({ App }) => {
      if (gone) return;
      const handle = App.addListener("backButton", () => onBack.current(() => App.minimizeApp()));
      remove = () => handle.then((h) => h.remove());
    });
    return () => {
      gone = true;
      remove?.();
    };
  }, []);

  // A new page starts at its top, and at its heading, so a screen reader says where it is.
  const shown = useRef(page);
  useEffect(() => {
    if (shown.current === page) return;
    shown.current = page;
    pageRef.current?.scrollTo?.(0, 0);
    pageRef.current?.querySelector("h1")?.focus({ preventScroll: true });
  }, [page]);

  const goOn = (withDropbox: boolean) => {
    setDropbox(withDropbox);
    setPage("folder");
  };
  // One folder screen at a time: a second tap while Android opens it asks nothing.
  const asking = useRef(false);
  const once = (ask: () => Promise<void>) => async () => {
    if (asking.current) return;
    asking.current = true;
    try {
      await ask();
    } finally {
      asking.current = false;
    }
  };
  /** A folder that can't be had, with why, or (null) Android's screen left without one. */
  const notHad = (why: NotTaken | null) => {
    setRefused(why);
    setPage("retry");
  };
  // Leaving the screen Change opened changes nothing: the folder on show still stands.
  const change = once(async () => {
    const got = await pickFolder(access, undefined, inUse);
    if (typeof got === "string") notHad(got);
    else if (got) setChosen(got);
  });
  const askForFolder = async () => {
    // Made first, so Android's screen opens inside it.
    const { initial } = await access.ensureDefault({ name: folderName });
    const got = await pickFolder(access, initial, inUse);
    if (!got || typeof got === "string") notHad(got);
    else onDone({ folder: got, dropbox });
  };
  const useThis = once(async () =>
    chosen ? onDone({ folder: chosen, dropbox }) : await askForFolder(),
  );
  const tryAgain = once(askForFolder);

  if (page === "welcome") {
    return (
      <Page head ref={pageRef}>
        <div
          style={{
            flexShrink: 0,
            // A little under a step's mark, as there is no Back above it.
            padding: `calc(${STEP_TOP} + 20px) 4px 16px`,
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
          }}
        >
          <h1 tabIndex={-1} style={{ margin: 0, maxWidth: "100%", outline: "none" }}>
            <Lockup width={296} />
          </h1>
          <p
            style={{
              margin: "18px 0 0",
              fontSize: 17,
              lineHeight: 24 / 17,
              textAlign: "center",
              textWrap: "balance",
              color: TEXT.secondary,
            }}
          >
            Your notes are ordinary files you own.
          </p>
          <div style={{ width: "100%", display: "grid", gap: 12, marginTop: 44 }}>
            <Choice
              icon={<PhoneIcon size={26} />}
              label="Use on this phone"
              detail="No account needed"
              onClick={() => goOn(false)}
            />
            <Choice
              icon={<DropboxGlyph size={26} />}
              label={USE_DROPBOX}
              detail="Same notes on every device"
              onClick={() => goOn(true)}
            />
          </div>
        </div>
      </Page>
    );
  }

  const folderMark = (
    <span style={{ display: "flex", color: theme.ACCENT.text }}>
      <FolderIcon size={54} strokeWidth={1.5} />
    </span>
  );

  if (page === "retry") {
    return (
      <Page head ref={pageRef}>
        <Step mark={folderMark} title="No folder chosen" onBack={back}>
          <p
            role={refused ? "alert" : undefined}
            style={{
              margin: "10px 0 24px",
              fontSize: 15,
              lineHeight: 22 / 15,
              textWrap: "balance",
              color: refused ? theme.SEMANTIC.error : TEXT.secondary,
            }}
          >
            {refused ? WHY_NOT[refused] : "Choose one to keep your notes in."}
          </p>
          <StepButton onClick={tryAgain}>Try again</StepButton>
          {/* The way on for someone who will not, or cannot, give a folder; its cost in the same breath. */}
          <button
            type="button"
            className="press"
            aria-describedby="in-app-cost"
            onClick={() => setAskInApp(true)}
            style={{ ...quietButton, marginTop: 44, fontWeight: 500, color: theme.ACCENT.text }}
          >
            Keep notes inside the app instead
          </button>
          <p
            id="in-app-cost"
            style={{
              margin: 0,
              display: "flex",
              alignItems: "center",
              gap: 8,
              fontSize: 14,
              lineHeight: 20 / 14,
              color: TEXT.secondary,
            }}
          >
            <span style={{ display: "flex", flexShrink: 0, color: theme.SEMANTIC.warning }}>
              <WarningIcon size={18} />
            </span>
            Uninstalling the app deletes them.
          </p>
        </Step>
        <ConfirmDialog
          confirm={askInApp ? KEEP_IN_APP : null}
          onCancel={() => setAskInApp(false)}
          onConfirm={() => onDone({ folder: null, dropbox })}
          onAlt={undefined}
        />
      </Page>
    );
  }

  return (
    <Page head ref={pageRef}>
      <Step mark={folderMark} title={NOTES_FOLDER_TITLE} onBack={back}>
        <div style={{ maxWidth: "100%", marginBottom: 12 }}>
          <Chosen
            value={chosen ? folderLabel(chosen) : `Documents/${folderName}`}
            change="Change folder"
            onChange={change}
          />
        </div>
        <StepButton
          onClick={useThis}
          hint={chosen ? undefined : "Android will ask you to confirm."}
        >
          Use this folder
        </StepButton>
      </Step>
    </Page>
  );
}

/**
 * In the app's place when the chosen folder cannot be reached (moved,
 * renamed, removed, or its permission taken away). The only way on is to
 * choose it again: the app's own storage is never offered here, where it
 * would read as every note being gone.
 */
export function FolderLost({
  taken = [],
  unsaved = false,
  onDone,
  access = FolderAccess,
}: {
  /** The folders other storage locations keep their notes in. */
  taken?: string[];
  /** Typing that couldn't be saved is kept in the app, to go back once a folder is chosen. */
  unsaved?: boolean;
  onDone: (folder: PickedFolder) => void;
  access?: FolderAccessPlugin;
}) {
  const { theme } = useTheme();
  const [refused, setRefused] = useState<NotTaken | null>(null);
  const again = async () => {
    const got = await pickFolder(access, undefined, taken);
    setRefused(typeof got === "string" ? got : null);
    if (got && typeof got !== "string") onDone(got);
  };
  return (
    <Page>
      <Title>Boojy Notes can't reach your notes folder</Title>
      <p style={{ margin: 0, color: theme.TEXT.secondary }}>
        It was moved, renamed or removed, or its permission was taken away. Boojy Notes has changed
        nothing. Choose the folder again to carry on.
      </p>
      {unsaved && (
        <p style={{ margin: "12px 0 0", color: theme.TEXT.secondary }}>
          Your latest edits are kept safe in the app, and go back into your notes once you choose.
        </p>
      )}
      {refused && (
        <p role="alert" style={{ margin: "12px 0 0", fontSize: 14, color: theme.SEMANTIC.error }}>
          {WHY_NOT[refused]}
        </p>
      )}
      <SmallButton kind="strong" onClick={again} style={TOUCH_BUTTON}>
        {withArrow("Choose the folder again")}
      </SmallButton>
    </Page>
  );
}

/**
 * In the app's place while a move from the app's storage into a folder runs
 * (`moveToFolder.ts`), before the app starts in that folder. Nothing to press:
 * closing the app is safe, and the next start carries on.
 */
export function MovingNotes({ done, total }: { done: number; total: number }) {
  const { theme } = useTheme();
  return (
    <Page>
      <div style={{ flexGrow: 1 }} />
      <h1 style={HEADING}>Moving your notes</h1>
      <p
        role="status"
        style={{ margin: 0, textAlign: "center", color: theme.TEXT.secondary }}
        data-testid="moving-count"
      >
        {total ? `${done} of ${total} files` : "Getting ready…"}
      </p>
      <div style={{ flexGrow: 2 }} />
    </Page>
  );
}

/** A move that could not finish: the notes are where they were, and the app opens there. */
export function NotMoved({ reason, onDone }: { reason: string; onDone: () => void }) {
  const { theme } = useTheme();
  return (
    <Page>
      <Title>Your notes were not moved</Title>
      <p style={{ margin: 0, color: theme.TEXT.secondary }}>
        They are still inside the app, unchanged. Files already copied to the folder were left
        there; you can delete them.
      </p>
      <p role="alert" style={{ margin: "12px 0 0", fontSize: 14, color: theme.SEMANTIC.error }}>
        {reason}
      </p>
      <SmallButton kind="strong" onClick={onDone} style={TOUCH_BUTTON}>
        {withArrow("Continue")}
      </SmallButton>
    </Page>
  );
}
