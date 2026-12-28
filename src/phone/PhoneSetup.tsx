import { useEffect, useRef, useState } from "react";
import { useTheme } from "../hooks/useTheme";
import {
  NOTES_FOLDER_TITLE,
  SETUP_INTRO,
  USE_DROPBOX,
  USE_LOCALLY,
  WELCOME_TITLE,
} from "../constants/setupCopy";
import { NAV_BAR_H, STATUS_BAR_H } from "../utils/uiScale";
import {
  ArrowRightIcon,
  BackIcon,
  ChevronRightIcon,
  CloseIcon,
  FolderIcon,
} from "../components/Icons";
import Wordmark from "../components/Wordmark";
import { SectionTitle, SmallButton } from "../components/settings/SettingsPrimitives";
import {
  FolderAccess,
  type FolderAccessPlugin,
  folderLabel,
  type PickedFolder,
  treesOverlap,
} from "./folderFiles";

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

/** The page both first-run screens stand on: the app's ground, clear of Android's bars. */
function Page({ children }: { children: React.ReactNode }) {
  const { theme } = useTheme();
  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        boxSizing: "border-box",
        display: "flex",
        flexDirection: "column",
        // The button at the foot stands clear of the edge, where a thumb rests.
        padding: `calc(${STATUS_BAR_H} + 32px) 24px calc(${NAV_BAR_H} + 64px)`,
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

/** What setup came to: the folder, null for the app's own storage, and whether to connect Dropbox next. */
export interface SetupAnswer {
  folder: PickedFolder | null;
  dropbox: boolean;
}

/** A 44px icon button at a page's top edge. */
const TOP_BUTTON = {
  width: 44,
  height: 44,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  border: "none",
  background: "transparent",
} as const;

/**
 * First launch on the phone, in two pages. The first is the desktop's welcome
 * and its two choices; × is the first of them. The second is the notes folder
 * (`Documents/<folderName>` unless another is chosen), whichever was chosen:
 * Dropbox syncs a folder on the phone, so there must be one. Continue passes
 * through Android's own folder screen once (an app cannot take a shared folder
 * unasked); a folder already granted goes straight on. Dropbox itself is
 * connected afterwards, from Settings (`openSettingsToConnect`).
 *
 * Keeping the notes inside the app is not offered up front: it is the answer
 * that loses them on uninstall. It appears once Android's screen was left or
 * a folder refused, so nobody is held at setup.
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
  const { theme, setThemeMode } = useTheme();
  const { TEXT } = theme;
  const [page, setPage] = useState<1 | 2>(1);
  const [dropbox, setDropbox] = useState(false);
  const [chosen, setChosen] = useState<PickedFolder | null>(granted);
  const [refused, setRefused] = useState<NotTaken | null>(null);
  const [offerApp, setOfferApp] = useState(false);

  // A fresh install starts on System, as the desktop's does.
  useEffect(() => {
    setThemeMode("auto");
  }, [setThemeMode]);

  // Android's Back: the first page from the second, out of the app from the first.
  useEffect(() => {
    let remove: (() => void) | undefined;
    let gone = false;
    import("@capacitor/app").then(({ App }) => {
      if (gone) return;
      const handle = App.addListener("backButton", () => {
        if (page === 2) setPage(1);
        else App.minimizeApp();
      });
      remove = () => handle.then((h) => h.remove());
    });
    return () => {
      gone = true;
      remove?.();
    };
  }, [page]);

  const goOn = (withDropbox: boolean) => {
    setDropbox(withDropbox);
    setPage(2);
  };
  const taken = (got: PickedFolder | NotTaken | null) => {
    setRefused(typeof got === "string" ? got : null);
    if (got && typeof got !== "string") return got;
    setOfferApp(true);
    return null;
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
  const choose = once(async () => {
    const got = taken(await pickFolder(access, undefined, inUse));
    if (got) setChosen(got);
  });
  const folderPath = chosen ? folderLabel(chosen) : `Documents/${folderName}`;
  const carryOn = once(async () => {
    if (chosen) return onDone({ folder: chosen, dropbox });
    // Made first, so Android's screen opens inside it.
    const { initial } = await access.ensureDefault({ name: folderName });
    const got = taken(await pickFolder(access, initial, inUse));
    if (got) onDone({ folder: got, dropbox });
  });

  if (page === 1) {
    // Centred, and a little above the middle: a first screen, not a form.
    return (
      <Page>
        <button
          type="button"
          aria-label="Skip"
          onClick={() => goOn(false)}
          style={{
            ...TOP_BUTTON,
            alignSelf: "flex-end",
            margin: "-20px -12px 0",
            color: TEXT.secondary,
          }}
        >
          <CloseIcon />
        </button>
        <div style={{ flexGrow: 1 }} />
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
          <Wordmark height={40} />
          <h1 style={{ ...HEADING, marginTop: 28 }}>{WELCOME_TITLE}</h1>
          <p
            style={{
              margin: 0,
              fontSize: 18,
              lineHeight: "27px",
              textAlign: "center",
              color: TEXT.secondary,
            }}
          >
            {SETUP_INTRO}
          </p>
          <SmallButton
            kind="strong"
            onClick={() => goOn(false)}
            style={{ ...TOUCH_BUTTON, justifyContent: "center", minWidth: 240 }}
          >
            {USE_LOCALLY}
          </SmallButton>
          <SmallButton
            onClick={() => goOn(true)}
            style={{ ...TOUCH_BUTTON, justifyContent: "center", minWidth: 240, marginTop: 12 }}
          >
            {USE_DROPBOX}
          </SmallButton>
        </div>
        <div style={{ flexGrow: 1.4 }} />
      </Page>
    );
  }

  // The same shape as the first page: one centred group, a little above the middle.
  return (
    <Page>
      {/* Back, and the mark on its line: the same app as the page before. */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "44px 1fr 44px",
          alignItems: "center",
          margin: "-20px -12px 0",
        }}
      >
        <button
          type="button"
          aria-label="Back"
          onClick={() => setPage(1)}
          style={{ ...TOP_BUTTON, color: TEXT.primary }}
        >
          <BackIcon />
        </button>
        <div style={{ display: "flex", justifyContent: "center" }}>
          <Wordmark height={20} />
        </div>
      </div>
      <div style={{ flexGrow: 1 }} />
      <div style={{ display: "flex", flexDirection: "column" }}>
        <h1 style={{ ...HEADING, marginBottom: 24 }}>Choose where to keep your notes</h1>

        {/* The folder: its name over a row that holds the path and changes it, and what it is under. */}
        <div style={{ display: "flex", justifyContent: "center", marginBottom: 10 }}>
          <SectionTitle title={NOTES_FOLDER_TITLE} />
        </div>
        <button
          type="button"
          aria-label={`${NOTES_FOLDER_TITLE}: ${folderPath}`}
          onClick={choose}
          style={{
            display: "flex",
            alignItems: "center",
            gap: 14,
            minHeight: 56,
            padding: "10px 12px 10px 16px",
            border: `1px solid ${theme.BG.divider}`,
            borderRadius: 14,
            background: theme.BG.editor,
            color: TEXT.primary,
            font: "inherit",
            textAlign: "left",
          }}
        >
          <span style={{ display: "flex", color: TEXT.secondary }}>
            <FolderIcon size={20} />
          </span>
          <span style={{ flexGrow: 1, minWidth: 0, overflowWrap: "anywhere" }}>{folderPath}</span>
          <span style={{ display: "flex", color: TEXT.muted }}>
            <ChevronRightIcon size={18} />
          </span>
        </button>
        <p
          style={{
            margin: "10px 0 0",
            fontSize: 14,
            lineHeight: "20px",
            textAlign: "center",
            color: TEXT.muted,
          }}
        >
          Where your notes are saved, as ordinary files.
          {!chosen && (
            <>
              <br />
              <span>Android will ask you to confirm it.</span>
            </>
          )}
        </p>
        {refused && (
          <p
            role="alert"
            style={{
              margin: "8px 0 0",
              fontSize: 14,
              textAlign: "center",
              color: theme.SEMANTIC.error,
            }}
          >
            {WHY_NOT[refused]}
          </p>
        )}

        {dropbox && (
          <p style={{ margin: "20px 0 0", textAlign: "center", color: TEXT.secondary }}>
            Next, you'll sign in to Dropbox. Nothing syncs until you confirm it.
          </p>
        )}

        <SmallButton kind="strong" onClick={carryOn} style={TOUCH_BUTTON}>
          {withArrow("Continue")}
        </SmallButton>
        {offerApp && (
          // The way on for someone who will not, or cannot, give a folder; its cost in the same breath.
          <button
            type="button"
            onClick={() => onDone({ folder: null, dropbox })}
            style={{
              margin: "12px 0 0",
              minHeight: 44,
              border: "none",
              background: "transparent",
              font: "inherit",
              fontSize: 15,
              lineHeight: "22px",
              color: theme.link.color,
            }}
          >
            Or keep notes inside the app{" "}
            <span style={{ color: TEXT.muted, whiteSpace: "nowrap" }}>(removed on uninstall)</span>
          </button>
        )}
      </div>
      <div style={{ flexGrow: 1.4 }} />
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
  onDone,
  access = FolderAccess,
}: {
  /** The folders other storage locations keep their notes in. */
  taken?: string[];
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
