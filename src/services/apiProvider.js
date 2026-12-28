import { onCommand } from "../phone/commands";
import {
  changeFolderStyles,
  parseFolderStyles,
  serializeFolderStyles,
} from "../utils/folderStyles";
import { changePins } from "../utils/pinned";
import { isElectron, isPhone, keyBarInWeb } from "../utils/platform";

function pickFileWeb(accept) {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    if (accept) input.accept = accept;
    input.onchange = () => {
      const file = input.files?.[0];
      if (!file) {
        resolve(null);
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        resolve({
          fileName: file.name,
          dataBase64: reader.result.split(",")[1],
        });
      };
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(file);
    };
    input.addEventListener("cancel", () => resolve(null));
    input.click();
  });
}

const MIME_MAP = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  svg: "image/svg+xml",
  bmp: "image/bmp",
};

// The web build has no vault to keep pins in: this browser keeps them, by id.
const WEB_PINS = "boojy-pinned";
const webPins = () => {
  try {
    const list = JSON.parse(localStorage.getItem(WEB_PINS) ?? "[]");
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
};

const webPinChange = (change) => {
  const next = changePins(webPins(), change);
  try {
    localStorage.setItem(WEB_PINS, JSON.stringify(next));
  } catch {
    /* storage full or blocked */
  }
  return next;
};

// Nor for its folders' icons and colours: kept here by path. A folder renamed
// in the web build, a development surface, loses its own.
const WEB_FOLDER_STYLES = "boojy-folder-styles";
const webFolderStyles = () => {
  try {
    return parseFolderStyles(localStorage.getItem(WEB_FOLDER_STYLES));
  } catch {
    return new Map();
  }
};

const webAPI = {
  readFolderStyles: async () => [...webFolderStyles()],
  styleFolder: async (path, choice) => {
    const next = changeFolderStyles(webFolderStyles(), { path, choice });
    localStorage.setItem(WEB_FOLDER_STYLES, serializeFolderStyles(next));
    return [...next];
  },
  readPins: async () => webPins(),
  togglePin: async (id) => webPinChange({ toggle: id }),
  setPins: async (ids, on) => webPinChange(on ? { added: ids } : { removed: ids }),
  placePin: async (id, before) => webPinChange({ placed: id, before }),
  pickImageFile: () => pickFileWeb("image/*"),
  pickFile: () => pickFileWeb(),
  saveImage: ({ fileName, dataBase64 }) => {
    const ext = fileName.split(".").pop()?.toLowerCase() || "png";
    const mime = MIME_MAP[ext] || "image/png";
    return `data:${mime};base64,${dataBase64}`;
  },
  saveAttachment: ({ dataBase64 }) => {
    return {
      filename: `data:application/octet-stream;base64,${dataBase64}`,
      size: Math.round((dataBase64.length * 3) / 4),
    };
  },
};

export function getAPI() {
  if (isElectron) return window.electronAPI;
  // The phone's vault answers the note-file calls (src/phone/install.ts); the
  // web fallbacks cover pickers and pasted pictures.
  if (isPhone) return { ...webAPI, ...window.boojyPhoneAPI };
  // The bar's commands, as the phone's API carries them.
  if (keyBarInWeb) return { ...webAPI, onMenuCommand: onCommand };
  return webAPI;
}
