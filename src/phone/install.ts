import { App } from "@capacitor/app";
import { Capacitor } from "@capacitor/core";
import { onCommand } from "./commands";
import { capacitorFiles, type FileOps, fileAddress, type PrivateFiles } from "./files";
import {
  FolderAccess,
  folderAddress,
  folderFiles,
  folderLabel,
  folderReached,
  type PickedFolder,
  reachableFolder,
} from "./folderFiles";
import { folderInUse, type FolderInUse, type HeldFolder } from "./folderInUse";
import {
  type LocationRow,
  type Locations,
  freeName,
  nameProblem,
  newLocationId,
  prefixOf,
  readLocations,
  removeLocationFiles,
  scopedFiles,
  writeLocations,
} from "./locations";
import { forgetLastSynced, readConnection } from "../sync/syncWorker";
import { createPhoneSync } from "./phoneSync";
import { syncFolderName } from "../sync/syncFolder";
import { createPhoneVault, forgetSync, VAULT } from "./phoneVault";
import { holdFelt } from "./haptics";
import { JOURNAL, setJournalAside } from "./journal";
import { clearCopied, copyNotes } from "./moveToFolder";
import { watchOutside } from "./outsideWatch";
import { routedFiles } from "./routedFiles";
import { settingsPageToOpen } from "./reopenSettings";
import { connectWasAsked, firstConnectPage, startWithConnect } from "./startConnect";
import { selectWordAt } from "./selectWord";
import { anyUnsaved, type PutBack } from "./unsaved";
import { hasBeenUsed, readStorage, startFor, writeChoice } from "./storageChoice";
import { askFolderAgain, askStorage, sayNotMoved, showMoving } from "./storageScreens";

/** The folder a first launch suggests; the test app's is its own, beside the everyday app's. */
const FOLDER_NAME =
  import.meta.env.VITE_BOOJY_TEST_APP === "1" ? "Boojy Notes (test)" : "Boojy Notes";

/**
 * A move into `to` that a press in Settings began (`moveToFolder` below), run
 * here where no note is open and nothing syncs. The folder is the choice only
 * once every file is in it whole; then the app's own copies go. Killed at any
 * point, the next start carries on from the record. A move that fails leaves
 * the notes in the app's storage, and says so.
 */
async function finishMove(
  priv: PrivateFiles,
  to: PickedFolder,
  others: string[],
): Promise<PickedFolder | null> {
  const screen = showMoving();
  const folder = folderFiles(to, priv);
  try {
    // A copy the app died in the middle of is written whole first.
    await folder.recover("");
    await copyNotes(priv, VAULT, folder, screen.progress);
    await writeChoice(priv, "folder", { folder: to, clearing: true });
  } catch (error) {
    console.warn("[folder] move failed:", error);
    await writeChoice(priv, "app");
    // Copies cut short were this folder's: left, a later move would write them into its own.
    for (const { name } of await priv.list(JOURNAL).catch(() => [])) {
      await priv.remove(`${JOURNAL}/${name}`).catch(() => {});
    }
    await FolderAccess.release({ tree: to.tree }).catch(() => {});
    screen.close();
    await sayNotMoved((error as Error)?.message ?? String(error));
    return null;
  }
  await clearMoved(priv, to);
  await reachableFolder(FolderAccess, to, others);
  screen.close();
  return to;
}

/** The app's own copies of notes now in `folder` go; a failure is left for the next start. */
async function clearMoved(priv: PrivateFiles, folder: PickedFolder) {
  try {
    await clearCopied(priv, VAULT, folderFiles(folder, priv));
    await writeChoice(priv, "folder", { folder });
  } catch (error) {
    console.warn("[folder] clearing the app's copies failed:", error);
  }
}

/** What a location's own files say of it: where its notes are, and what it syncs with in Dropbox. */
interface Kept {
  id: string;
  storage: Awaited<ReturnType<typeof readStorage>>;
  binding: Awaited<ReturnType<typeof readConnection>>;
}

/** Every location's records, each read once and all at the same time: a start waits on them. */
const keptOf = (root: PrivateFiles, { list }: Locations): Promise<Kept[]> =>
  Promise.all(
    list.map(async ({ id }) => {
      const files = scopedFiles(root, prefixOf(id));
      const [storage, binding] = await Promise.all([readStorage(files), readConnection(files)]);
      return { id, storage, binding };
    }),
  );

/** The folders the other storage locations keep their notes in, or are moving them to. */
const foldersElsewhere = (locations: Locations, kept: Kept[]): HeldFolder[] =>
  locationRows(locations, kept)
    .filter((row) => !row.open)
    .flatMap(({ id, name }) => {
      const storage = kept.find((k) => k.id === id)?.storage;
      return [storage?.folder, storage?.moving].flatMap((folder) =>
        folder ? [{ folder, location: name }] : [],
      );
    });

/**
 * The folder the open location keeps its notes in, or null for the app's own
 * storage: asked at a fresh install's first launch, and asked again when a
 * chosen folder can no longer be reached (`storageChoice.ts` has the rules).
 * `held` are the other locations' folders: theirs, never this one's.
 */
async function notesFolder(priv: PrivateFiles, held: HeldFolder[]): Promise<PickedFolder | null> {
  const others = held.map(({ folder }) => folder.tree);
  const record = await readStorage(priv);
  if (record?.moving) return finishMove(priv, record.moving, others);
  const choice = record?.kind ?? null;
  const used = choice === null && (await hasBeenUsed(priv));
  // Only Android has folders to pick: the page in a browser (`pnpm dev:phone`) never asks.
  const canAsk = Capacitor.isNativePlatform();
  // An install that was never offered a folder never asks Android about one.
  // A folder chosen before the choice kept it is the grant no other location holds.
  const granted =
    choice === "folder" || (!used && canAsk)
      ? record?.folder
        ? await folderReached(record.folder)
        : await reachableFolder(FolderAccess, undefined, others)
      : null;
  const start = startFor({ choice, folder: granted, used, canAsk });
  if (start === "app") return null;
  if (start === "folder" || start === "lost") {
    let folder = granted;
    if (!folder) {
      // Before the question: a save cut short was the lost folder's, whatever is chosen.
      await setJournalAside(priv);
      folder = await askFolderAgain(held, await anyUnsaved(priv));
      await reachableFolder(FolderAccess, folder, others);
      // The folder chosen may be another, or the old one made again and
      // empty (the same address then): the record would read every note as
      // deleted here, and sync would delete them all from Dropbox. Without
      // it the next pass merges. It goes before the folder is the choice.
      await forgetSync(priv);
      await forgetLastSynced(priv);
    }
    if (record?.clearing) await clearMoved(priv, folder);
    else if (record?.folder?.tree !== folder.tree) await writeChoice(priv, "folder", { folder });
    return folder;
  }
  const { folder: picked, dropbox } = await askStorage(FOLDER_NAME, granted, held);
  await writeChoice(priv, picked ? "folder" : "app", picked ? { folder: picked } : {});
  if (picked) await reachableFolder(FolderAccess, picked, others);
  // Only once the storage is settled: a sign-in left or cut short leaves a phone set up for local use.
  if (dropbox) await startWithConnect();
  return picked;
}

/**
 * The locations as Home lists them. One with no name of its own (the first,
 * until it is renamed) is called what Home's heading calls it: the Dropbox
 * folder it syncs with, or "Phone".
 */
const locationRows = ({ open, list }: Locations, kept: Kept[]): LocationRow[] =>
  list.map(({ id, name }) => {
    const { storage, binding } = kept.find((k) => k.id === id) ?? { storage: null, binding: null };
    return {
      id,
      name: name ?? (binding ? syncFolderName(binding.folder) : "Phone"),
      named: name !== undefined,
      open: id === open,
      dropbox: binding ? binding.folder : null,
      phone: storage?.folder ? folderLabel(storage.folder) : null,
      account: binding?.email ?? null,
      lastSynced: binding?.lastSynced ?? null,
    };
  });

/**
 * How long a start waits for the notes before it draws without them: Home is
 * whole on its first frame, never its top row over an empty list, unless the
 * read is slower than a person would wait at a blank screen. Then it shows
 * and fills.
 */
const NOTES_WAIT_MS = 1000;

/**
 * The same for a start with no launch screen over it (the page reloaded: a
 * move, a folder chosen again), where the wait is a blank page.
 */
const NOTES_WAIT_BARE_MS = 250;

/**
 * How long after its notes a start that took kept text compares them with
 * their files: after the first sync pass as a rule, which the reading slows.
 */
const KEPT_LOOK_AFTER_MS = 4000;

const reloaded = () =>
  (performance.getEntriesByType?.("navigation")[0] as PerformanceNavigationTiming | undefined)
    ?.type === "reload";

/**
 * A read made before the app renders, kept for the first to ask: Home then
 * draws its notes on its first frame, not an empty list and then the notes.
 * Every later call reads afresh; a read that failed fails for its asker.
 * `drop` forgets it: something changed before anyone was listening.
 */
function readAhead<T>(read: (() => Promise<T>) | undefined) {
  let first = read?.() ?? null;
  return {
    ready: Promise.resolve(first).then(
      () => {},
      () => {},
    ),
    read: () => {
      const answer = first ?? (read as () => Promise<T>)();
      first = null;
      return answer;
    },
    drop: () => {
      first = null;
    },
  };
}

/**
 * Starts the app again in `next`'s open location: `saved` writes the editor's
 * waiting edits, then, with the vault at rest, the list is written and the
 * page reloaded. A sync pass cut off by it is one the next start repeats.
 * `before` holds the reload alone (a press still fading), not the work before it.
 */
async function startIn(
  root: FileOps,
  atRest: <T>(work: () => Promise<T>) => Promise<T>,
  next: Locations,
  saved: () => Promise<unknown>,
  before?: Promise<unknown>,
) {
  await saved();
  await atRest(async () => {
    await writeLocations(root, next);
    await before;
    location.reload();
  });
}

/** What Add location came to: the new location's id, or why none; nothing is said of a picker that was left. */
export type AddAnswer = { added: string } | FolderInUse | "cancelled" | "refused";

/** What a press on "Move notes to a folder…" came to; `moving` is followed by a restart. */
export type MoveAnswer = "moving" | "cancelled" | "refused" | "not-empty" | FolderInUse;

/**
 * Settings' "Move to a folder…", for notes kept in the app's storage.
 * Android's folder screen opens in `Documents/<FOLDER_NAME>`; the folder
 * taken must be on the phone and empty (nothing is merged), and no other
 * location's: `others` reads theirs at the press, as one may have been added
 * since the start. `saved` writes
 * the editor's waiting edits; then, with the vault at rest, the move is
 * recorded and the app starts again to make it (`finishMove`).
 */
async function moveToFolder(
  priv: FileOps,
  atRest: <T>(work: () => Promise<T>) => Promise<T>,
  saved: () => Promise<unknown>,
  others: () => Promise<HeldFolder[]>,
): Promise<MoveAnswer> {
  const { initial } = await FolderAccess.ensureDefault({ name: FOLDER_NAME });
  const got = await FolderAccess.pick({ initial });
  if (got.refused) return "refused";
  if (!got.picked || !got.tree || !got.root) return "cancelled";
  const taken = folderInUse(got.tree, await others());
  if (taken) {
    // Another location's own grant is kept; one over or under it is given back.
    if (taken.inUse !== "same") await FolderAccess.release({ tree: got.tree });
    return taken;
  }
  const to = { tree: got.tree, root: got.root };
  const { entries } = await FolderAccess.list({ tree: to.tree, id: to.root });
  if (entries.some((e) => !e.name.startsWith("."))) {
    await FolderAccess.release({ tree: to.tree });
    return "not-empty";
  }
  await saved();
  await atRest(async () => {
    await writeChoice(priv, "app", { moving: to });
    location.reload();
  });
  return "moving";
}

/**
 * Runs before the app renders, on the phone only (main.jsx). The app is built
 * for the open storage location (`locations.ts`): its vault answers the
 * editor's file calls (`getAPI()` returns it), and sync starts if a Dropbox
 * folder is connected; with none, the notes are the phone's alone until one
 * is connected from Settings. `home` is whether the first frame is Home: a
 * start that opens on Settings doesn't wait for the notes behind it.
 */
export async function installPhone({ home = true }: { home?: boolean } = {}) {
  const root = capacitorFiles();
  // A save the app died in the middle of is finished or undone before anything reads.
  await root.recover("state");
  // The list as it stands: a rename or a removal changes it while the app runs.
  let locations = await readLocations(root);
  const prefix = prefixOf(locations.open);
  // Everything from here on is the open location's: its own state, vault and bin.
  const priv = scopedFiles(root, prefix);
  if (prefix) await priv.recover("state");
  const kept = await keptOf(root, locations);
  const others = foldersElsewhere(locations, kept);
  const folder = await notesFolder(priv, others);
  // A location just added for Dropbox: it is open now, so it can connect.
  const connects = connectWasAsked(locations.open);
  if (connects && !kept.find((k) => k.id === locations.open)?.binding) {
    await startWithConnect("added");
  }
  // With a folder, the vault is the folder's and the rest stays private.
  const files: FileOps = folder ? routedFiles(priv, folderFiles(folder, priv), VAULT) : priv;
  await files.recover("vault");
  let sync: ReturnType<typeof createPhoneSync> | null = null;
  const vault = createPhoneVault(files, {
    onLocalChange: () => sync?.localChanged(),
    place: folder?.tree ?? "",
  });
  // What was typed as the last start lost its folder goes back before anything reads or syncs.
  let putBack: PutBack | null = await vault.putBackUnsaved().catch((error) => {
    console.error("[unsaved]", error);
    return null;
  });
  /** The window's part of starting again: its typing saved, or kept for the next start. */
  let settled: () => Promise<boolean> = async () => true;
  // The Dropbox folders the other locations sync with are theirs alone.
  // The list as this start found it, for the first frame; the open one's folder as just settled.
  const listed = locationRows(locations, kept).map((l) =>
    l.open ? { ...l, phone: folder ? folderLabel(folder) : null } : l,
  );
  const taken = kept.flatMap((k) => (k.id !== locations.open && k.binding ? [k.binding] : []));
  sync = createPhoneSync(files, vault.store, { taken: async () => taken });
  // The notes and the folders, read while sync starts.
  const notes = readAhead(vault.api.readAllNotes);
  const folders = readAhead(vault.api.readFolders);
  // A change sync makes before the app is listening is in neither: both are then read afresh.
  const { onFileChanged, onFileMoved, onFileDeleted, onFoldersChanged, onEditTimes } = vault.api;
  for (const on of [onFileChanged, onFileMoved, onFileDeleted, onFoldersChanged, onEditTimes])
    on?.(() => {
      notes.drop();
      folders.drop();
    });
  // The vault's file calls, the menu bar's command channel (the bar above the
  // keyboard sends on it), the feel of a hold, and sync for Home's folder row.
  (window as unknown as { boojyPhoneAPI: unknown }).boojyPhoneAPI = {
    ...vault.api,
    readAllNotes: notes.read,
    readFolders: folders.read,
    attachmentAddress: folder
      ? folderAddress(folder, Capacitor.convertFileSrc)
      : await fileAddress(prefix + VAULT),
    onMenuCommand: onCommand,
    holdFelt,
    selectWordAt,
    sync: {
      status: sync.status.status,
      subscribe: sync.status.subscribe,
      syncNow: sync.syncNow,
      answerHeld: sync.answerHeld,
      signInAgain: sync.signInAgain,
      connect: sync.connect,
      disconnect: sync.disconnect,
    },
    locations: {
      listed,
      list: async () => locationRows(locations, await keptOf(root, locations)),
      // Another location is another start: the app is built for one (`locations.ts`).
      open: (id: string, saved: () => Promise<unknown>, before?: Promise<unknown>) => {
        if (!locations.list.some((l) => l.id === id)) throw new Error("No such storage location");
        return startIn(root, vault.atRest, { ...locations, open: id }, saved, before);
      },
      /**
       * Adds a folder as a location, as the desktop's Add location does:
       * Android's folder screen, and the folder taken joins the list under
       * its own name. Opening it is the caller's (`open`). Its choice is written
       * before the list, so a location listed always knows its folder.
       */
      add: async (): Promise<AddAnswer> => {
        const got = await FolderAccess.pick({});
        if (got.refused) return "refused";
        if (!got.picked || !got.tree || !got.root) return "cancelled";
        const picked = { tree: got.tree, root: got.root };
        // No two locations share files: not the same folder, nor one inside another.
        const kept = await keptOf(root, locations);
        const rows = locationRows(locations, kept);
        const own = rows.find((l) => l.open)?.name ?? "Phone";
        const held = [
          ...foldersElsewhere(locations, kept),
          ...(folder ? [{ folder, location: own }] : []),
        ];
        const inUse = folderInUse(picked.tree, held);
        if (inUse) {
          // Another's own grant is kept; one over or under it is given back.
          if (inUse.inUse !== "same") await FolderAccess.release({ tree: picked.tree });
          return inUse;
        }
        const id = newLocationId();
        const taken = rows.map((l) => l.name);
        const name = freeName(folderLabel(picked).split("/").pop() || "Notes", taken);
        // A list that couldn't be read stays unwritten (`writeLocations` refuses it).
        const next = { ...locations, list: [...locations.list, { id, name }] };
        if (next.damaged) await writeLocations(root, next); // refuses, before anything is written
        await writeChoice(scopedFiles(root, prefixOf(id)), "folder", { folder: picked });
        await writeLocations(root, next);
        locations = next;
        return { added: id };
      },
      /** A name in the app alone: its folder, and its Dropbox folder, keep theirs. */
      rename: async (id: string, name: string) => {
        const rows = locationRows(locations, await keptOf(root, locations));
        const problem = nameProblem(
          name,
          rows.filter((l) => l.id !== id).map((l) => l.name),
        );
        if (problem) throw new Error(problem);
        const next = {
          ...locations,
          list: locations.list.map((l) => (l.id === id ? { id, name: name.trim() } : l)),
        };
        await writeLocations(root, next);
        locations = next;
      },
      /**
       * Forgets a location that is not open: off the list first, then its own
       * files in the app's storage, then its folder's grant. The folder and
       * the notes in it stay; a location kept inside the app loses its notes,
       * which Settings says before asking. Killed part-way, what is left is
       * files nothing lists.
       */
      remove: async (id: string) => {
        if (id === locations.open) throw new Error("The open storage location can't be removed");
        if (!locations.list.some((l) => l.id === id)) return;
        const kept = (await readStorage(scopedFiles(root, prefixOf(id))))?.folder;
        const next = { ...locations, list: locations.list.filter((l) => l.id !== id) };
        await writeLocations(root, next);
        locations = next;
        await removeLocationFiles(root, id);
        if (kept) await FolderAccess.release({ tree: kept.tree }).catch(() => {});
      },
    },
    onFolderLost: (settle: () => Promise<boolean>) => {
      settled = settle;
    },
    // Said once, however often the app asks.
    takePutBack: () => {
      const said = putBack;
      putBack = null;
      return said;
    },
    // Where the notes are, for Settings: the folder as a person reads it, or null inside the app.
    notesFolder: folder ? folderLabel(folder) : null,
    // Offered only where there is a folder to move to, and the notes are not in one.
    moveToFolder:
      !folder && Capacitor.isNativePlatform()
        ? (saved: () => Promise<unknown>) =>
            moveToFolder(priv, vault.atRest, saved, async () =>
              foldersElsewhere(locations, await keptOf(root, locations)),
            )
        : undefined,
  };
  const read = Promise.all([notes.ready, folders.ready]);
  const longEnough = new Promise((done) =>
    setTimeout(
      done,
      !home || settingsPageToOpen() || firstConnectPage()
        ? 0
        : reloaded()
          ? NOTES_WAIT_BARE_MS
          : NOTES_WAIT_MS,
    ),
  );
  await Promise.all([sync.start(), Promise.race([read, longEnough])]);
  if (!folder) return;
  // Other apps write the folder too, and Android sends no word of it. A
  // folder gone while the app runs is asked for again by a fresh start.
  const watch = watchOutside({
    check: vault.checkOutside,
    stillThere: async () => (await folderReached(folder)) !== null,
    // Never over typing that is nowhere else: then the notes stay on screen, and the next look asks again.
    lost: async () => {
      if (!(await settled().catch(() => false))) return false;
      location.reload();
      return true;
    },
  });
  watch.active(true, false);
  let front = true;
  App.addListener("appStateChange", ({ isActive }) => {
    front = isActive;
    watch.active(isActive);
  });
  // A start that read every note compared each with its file. One that took
  // kept text did not: the thorough look is owed, once Home is drawn. (In the
  // background it is the return to the front that looks.)
  read.then(() =>
    setTimeout(() => {
      if (front && vault.textsBelieved()) watch.active(true, true);
    }, KEPT_LOOK_AFTER_MS),
  );
}
