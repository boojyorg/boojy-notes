import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ToastKind, ToastOptions } from "../hooks/useToast";
import { getAPI } from "../services/apiProvider";
import { versionOf } from "../utils/conflictCopy";
import type { LocationRow } from "./locations";
import type { PutBack } from "./unsaved";

type PhoneAPI = NonNullable<Window["boojyPhoneAPI"]>;
type ShowToast = (message: string, kind?: ToastKind, options?: ToastOptions) => unknown;

const TOAST_KEY = "move-to-folder";
const LOCATION_KEY = "storage-location";
const UNSAVED_KEY = "unsaved-typing";
const phoneAPI = () =>
  getAPI() as Partial<
    Pick<PhoneAPI, "notesFolder" | "moveToFolder" | "locations" | "onFolderLost" | "takePutBack">
  >;

/** Where typing the last start couldn't save went, in one notice that waits to be read. */
function sayPutBack({ back, copies, left }: PutBack, showToast: ShowToast) {
  const said: string[] = [];
  if (back.length)
    said.push(
      `Your unsaved edits were put back in ${back.length > 1 ? `${back.length} notes` : `“${back[0]}”`}.`,
    );
  if (copies.length)
    said.push(
      copies.length > 1
        ? `${copies.length} notes had changed, so your unsaved edits are beside them, named “${versionOf()}”.`
        : `A note had changed, so your unsaved edits are in “${copies[0]}”.`,
    );
  if (left)
    said.push(
      "Some unsaved edits couldn't be put back. They are kept, and tried at the next start.",
    );
  if (said.length) showToast(said.join(" "), left ? "warning" : "notice", { key: UNSAVED_KEY });
}

/**
 * Where the phone keeps its notes, for Settings: the folder as a person
 * reads it (null inside the app), and "Move to a folder…" while they are
 * inside the app. A folder taken restarts the app into the move; one refused
 * says why. Its own hook, not sync's: where the notes are is true with or
 * without Dropbox. Also the storage locations, for Home's heading: opening or
 * adding one writes the editor's waiting edits, then starts the app again.
 */
export function usePhoneStorage({
  showToast,
  settleForRestart,
}: {
  showToast: ShowToast;
  /** Saves the editor's waiting edits, or keeps them for the next start; false when neither worked (useFileSystem). */
  settleForRestart: () => Promise<boolean>;
}) {
  const api = useRef(phoneAPI()).current;
  // Every restart waits on this: one over typing that is nowhere else would lose it.
  const saved = useCallback(async () => {
    if (!(await settleForRestart())) throw new Error("your latest edits couldn't be saved first.");
  }, [settleForRestart]);
  useEffect(() => {
    api.onFolderLost?.(async () => {
      const settled = await settleForRestart();
      if (!settled)
        showToast(
          "Boojy Notes can't reach your notes folder or keep your latest edits. They are still on screen: copy them somewhere safe. The app will keep trying.",
          "error",
          { key: UNSAVED_KEY },
        );
      return settled;
    });
  }, [api, settleForRestart, showToast]);
  useEffect(() => {
    const done = api.takePutBack?.();
    if (done) sayPutBack(done, showToast);
  }, [api, showToast]);
  const move = api.moveToFolder;
  const moveToFolder = useMemo(
    () =>
      move &&
      (async () => {
        try {
          const answer = await move(saved);
          if (answer === "not-empty")
            showToast("That folder has files in it. Choose an empty folder.", "notice", {
              key: TOAST_KEY,
            });
          if (answer === "in-use")
            showToast("Another storage location keeps its notes in that folder.", "notice", {
              key: TOAST_KEY,
            });
          if (answer === "refused")
            showToast("Choose a folder on this phone.", "notice", { key: TOAST_KEY });
        } catch (error) {
          showToast(`Couldn't move your notes: ${(error as Error)?.message ?? error}`, "warning", {
            key: TOAST_KEY,
          });
        }
      }),
    [move, saved, showToast],
  );
  // The list the start read, so the first frame names the open location and lists the rest.
  const [locations, setLocations] = useState<LocationRow[]>(() => api.locations?.listed ?? []);
  const mounted = useRef(true);
  const relist = useCallback(async () => {
    try {
      const rows = await api.locations?.list();
      if (rows && mounted.current) setLocations(rows);
    } catch (error) {
      console.warn("[locations]", error);
    }
  }, [api]);
  useEffect(() => {
    mounted.current = true;
    relist();
    return () => {
      mounted.current = false;
    };
  }, [relist]);

  const restart = useCallback(
    async (start: (saved: () => Promise<unknown>) => Promise<void> | undefined, failed: string) => {
      try {
        await start(saved);
        return true;
      } catch (error) {
        showToast(`${failed}: ${(error as Error)?.message ?? error}`, "warning", {
          key: LOCATION_KEY,
        });
        return false;
      }
    },
    [saved, showToast],
  );
  const openLocation = useCallback(
    // `before` holds the restart itself, not the saving ahead of it: the press's fade, from Settings.
    (id: string, before?: Promise<unknown>) =>
      restart((saved) => api.locations?.open(id, saved, before), "Couldn't switch"),
    [api, restart],
  );

  // Neither starts the app again: the list is read afresh, and Home follows.
  const change = useCallback(
    async (work: () => Promise<void> | undefined, failed: string) => {
      try {
        await work();
        return true;
      } catch (error) {
        showToast(`${failed}: ${(error as Error)?.message ?? error}`, "warning", {
          key: LOCATION_KEY,
        });
        return false;
      } finally {
        await relist();
      }
    },
    [relist, showToast],
  );
  const renameLocation = useCallback(
    (id: string, name: string) =>
      change(() => api.locations?.rename(id, name), "Couldn't rename it"),
    [api, change],
  );
  // Android's folder screen, then the folder is in the list. Answers with its
  // id, for Settings to open it, or null when none was added.
  const addLocation = useCallback(async () => {
    let added: string | null = null;
    await change(async () => {
      const answer = await api.locations?.add();
      if (typeof answer === "object") added = answer.added;
      if (answer === "in-use")
        showToast("Another storage location keeps its notes in that folder.", "notice", {
          key: LOCATION_KEY,
        });
      if (answer === "refused")
        showToast("Choose a folder on this phone.", "notice", { key: LOCATION_KEY });
    }, "Couldn't add it");
    return added;
  }, [api, change, showToast]);
  const removeLocation = useCallback(
    (id: string) => change(() => api.locations?.remove(id), "Couldn't remove it"),
    [api, change],
  );

  return useMemo(
    () => ({
      notesFolder: api.notesFolder ?? null,
      moveToFolder,
      locations,
      openLocation,
      addLocation,
      renameLocation,
      removeLocation,
    }),
    [api, moveToFolder, locations, openLocation, addLocation, renameLocation, removeLocation],
  );
}

export type PhoneStorage = ReturnType<typeof usePhoneStorage>;
