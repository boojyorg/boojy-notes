import { useLayoutEffect } from "react";
import { createRoot } from "react-dom/client";
import GlobalStyles from "../components/GlobalStyles";
import { ThemeProvider } from "../context/ThemeContext";
import { useTheme } from "../hooks/useTheme";
import type { PickedFolder } from "./folderFiles";
import type { HeldFolder } from "./folderInUse";
import { FolderLost, MovingNotes, NotMoved, PhoneSetup, type SetupAnswer } from "./PhoneSetup";
import { StartShown } from "./startShown";

/** Lays the theme's ground under the page, so the moment between a screen here and the app is no white flash. */
function Ground() {
  const { theme } = useTheme();
  useLayoutEffect(() => {
    document.documentElement.style.background = theme.BG.standard;
  }, [theme]);
  return null;
}

/**
 * A screen in the app's place before the app exists (the vault is built on
 * its answer): its own small tree with the theme and the app's styles, gone once answered.
 */
function ask<T>(
  screen: (done: (answer: T) => void) => React.ReactNode,
  startMode?: "auto",
): Promise<T> {
  return new Promise((resolve) => {
    const root = createRoot(document.getElementById("root") as HTMLElement);
    const done = (answer: T) => {
      root.unmount();
      resolve(answer);
    };
    root.render(
      <ThemeProvider startMode={startMode}>
        <GlobalStyles />
        <Ground />
        <StartShown />
        {screen(done)}
      </ThemeProvider>,
    );
  });
}

/**
 * First launch: where the notes are kept, and whether Dropbox comes next. `taken`
 * are the other storage locations' folders, never this one's.
 */
export const askStorage = (
  folderName: string,
  granted: PickedFolder | null,
  taken: HeldFolder[] = [],
) =>
  ask<SetupAnswer>(
    (done) => <PhoneSetup folderName={folderName} granted={granted} taken={taken} onDone={done} />,
    // A fresh install starts on System, as the desktop's does, from its first frame.
    "auto",
  );

/**
 * The chosen folder is out of reach: the folder chosen again, never another
 * location's. `unsaved`: typing waits to go back into it.
 */
export const askFolderAgain = (taken: HeldFolder[] = [], unsaved = false) =>
  ask<PickedFolder>((done) => <FolderLost taken={taken} unsaved={unsaved} onDone={done} />);

/** A move to a folder under way: its count, until `close`. */
export function showMoving() {
  const root = createRoot(document.getElementById("root") as HTMLElement);
  const progress = (done: number, total: number) =>
    root.render(
      <ThemeProvider>
        <GlobalStyles />
        <Ground />
        <StartShown />
        <MovingNotes done={done} total={total} />
      </ThemeProvider>,
    );
  progress(0, 0);
  return { progress, close: () => root.unmount() };
}

/** The move failed: said, and the app opens on its own storage once read. */
export const sayNotMoved = (reason: string) =>
  ask<void>((done) => <NotMoved reason={reason} onDone={() => done()} />);
