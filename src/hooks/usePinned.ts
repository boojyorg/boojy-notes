import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { getAPI } from "../services/apiProvider";
import { changePins } from "../utils/pinned";

type API = Pick<
  NonNullable<Window["electronAPI"]>,
  "readPins" | "togglePin" | "setPins" | "placePin" | "onPinsChanged"
>;
const pins = () => getAPI() as Partial<API> | undefined;

/**
 * The open storage location's pinned notes, by id, in their order.
 *
 * The list is the vault's (`.boojy/pinned.json`), so the window never keeps
 * one of its own to write back: it asks for a change and shows the answer,
 * and it reads again whenever the file may have moved on without it (the
 * main process says so; so does coming back to the window, since another
 * device's change arrives through the sync folder unannounced).
 */
export function usePinned(vaultKey: string) {
  const [state, setState] = useState<{ key: string; ids: string[] }>({ key: vaultKey, ids: [] });
  // The newest request wins: a slow answer for the location just left is dropped.
  const asked = useRef(0);
  const show = useCallback(
    (answer: Promise<string[]> | undefined) => {
      const mine = ++asked.current;
      answer?.then(
        (ids) => mine === asked.current && setState({ key: vaultKey, ids }),
        () => {},
      );
    },
    [vaultKey],
  );

  useEffect(() => {
    const read = () => show(pins()?.readPins?.());
    read();
    const off = pins()?.onPinsChanged?.(read);
    window.addEventListener("focus", read);
    return () => {
      off?.();
      window.removeEventListener("focus", read);
    };
  }, [show]);

  const togglePin = useCallback((id: string) => show(pins()?.togglePin?.(id)), [show]);
  const setPins = useCallback(
    (ids: string[], on: boolean) => show(pins()?.setPins?.(ids, on)),
    [show],
  );
  // Shown at once, in the order asked for: a row let go in its new place
  // must be drawn there in the same frame. The file's answer then stands.
  const placePin = useCallback(
    (id: string, before: string | null) => {
      setState((s) =>
        s.key === vaultKey ? { key: s.key, ids: changePins(s.ids, { placed: id, before }) } : s,
      );
      show(pins()?.placePin?.(id, before));
    },
    [show, vaultKey],
  );
  return { pinned: state.key === vaultKey ? state.ids : EMPTY, togglePin, setPins, placePin };
}

const EMPTY: string[] = [];

// ── Whether the section is folded: this device's view, never the vault's ─────
const FOLD_KEY = "boojy-pinned-collapsed";
const listeners = new Set<() => void>();
let collapsed = (() => {
  try {
    return localStorage.getItem(FOLD_KEY) === "1";
  } catch {
    return false;
  }
})();

export function setPinnedCollapsed(next: boolean) {
  collapsed = next;
  try {
    localStorage.setItem(FOLD_KEY, next ? "1" : "0");
  } catch {
    /* storage full or blocked: the choice lasts this session */
  }
  for (const listener of listeners) listener();
}

export function usePinnedCollapsed(): boolean {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => collapsed,
  );
}
