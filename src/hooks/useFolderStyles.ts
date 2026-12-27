import { useCallback, useEffect, useRef, useState } from "react";
import { getAPI } from "../services/apiProvider";
import {
  changeFolderStyles,
  type FolderStyleChoice,
  type FolderStyleList,
  type FolderStyles,
} from "../utils/folderStyles";

type API = Pick<
  NonNullable<Window["electronAPI"]>,
  "readFolderStyles" | "styleFolder" | "onFolderStylesChanged"
>;
const api = () => getAPI() as Partial<API> | undefined;
const NONE: FolderStyles = new Map();

/**
 * The open storage location's folder icons and colours, and the one way to
 * change them. The vault keeps them (`.boojy/folders.json`), read as the pins
 * are (`usePinned`): asked for, never written back whole, and read again when
 * told or when the window is come back to. A choice shows at once; the file's
 * answer then stands, and one that could not be kept is taken back and said.
 */
export function useFolderStyles(vaultKey: string, onError: (message: string) => void) {
  const [state, setState] = useState({ key: vaultKey, styles: NONE });
  // The newest request wins: a slow answer for the location just left is dropped.
  const asked = useRef(0);
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;
  const show = useCallback(
    async (answer: Promise<FolderStyleList> | undefined) => {
      const mine = ++asked.current;
      const list = await answer;
      if (list && mine === asked.current) setState({ key: vaultKey, styles: new Map(list) });
    },
    [vaultKey],
  );
  const read = useCallback(() => {
    show(api()?.readFolderStyles?.()).catch(() => {});
  }, [show]);

  useEffect(() => {
    read();
    const off = api()?.onFolderStylesChanged?.(read);
    window.addEventListener("focus", read);
    return () => {
      off?.();
      window.removeEventListener("focus", read);
    };
  }, [read]);

  const styleFolder = useCallback(
    (path: string, choice: FolderStyleChoice) => {
      setState((s) =>
        s.key === vaultKey
          ? { key: s.key, styles: changeFolderStyles(s.styles, { path, choice }) }
          : s,
      );
      show(api()?.styleFolder?.(path, choice)).catch(() => {
        read();
        onErrorRef.current("The folder’s icon could not be saved");
      });
    },
    [show, read, vaultKey],
  );
  return { folderStyles: state.key === vaultKey ? state.styles : NONE, styleFolder };
}
