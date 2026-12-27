import { createContext } from "react";
import type { FolderStyles } from "../utils/folderStyles";

/** The open storage location's folder icons and colours (hooks/useFolderStyles.ts). */
export const FolderStylesContext = createContext<FolderStyles>(new Map());
