import { useRef } from "react";
import { autoNameIn, isAutoNamed } from "../utils/autoName";
import { isPhone } from "../utils/platform";
import { genNoteId, genBlockId } from "../utils/storage";
import { parentFolder, remapFolderPath, withinFolder, baseName } from "../utils/vaultPath";

export function useNoteCrud({
  commitNoteData,
  noteDataRef,
  setActiveNote,
  activeNote,
  setCustomFolders,
  customFolders,
  setExpanded,
  titleRef,
  setRenamingFolder,
  // Marks the row a folder copy landed in, so it can be found among its
  // alphabetical neighbours (SidebarContext).
  markNewFolder,
  // Desktop: useFileSystem's directory operations (create / rename / remove),
  // each answering with the path the disk holds. Null on web, where folders
  // live in memory beside the notes.
  folderOps = null,
  onError,
}) {
  // Making a note active has no effect on its "Most recent" position. A new or
  // duplicated note still rises to the top, because it becomes dirty the moment
  // it exists and useFileSystem stamps it as edited on the way to disk.
  const open = (id) => setActiveNote(id);
  // A new note made without a name gets the app's (`utils/autoName`): real in
  // the sidebar, the toolbar and the file, faint under the caret on the page,
  // where the first letter typed replaces it. The phone's stays blank, and its
  // write makes the file `Untitled.md`.
  const unnamed = (folder) => {
    if (isPhone) return { title: "" };
    const title = autoNameIn(noteDataRef.current, folder ?? null);
    return { title, autoName: title };
  };
  // `open: false` makes the note and leaves the reader where they are (the
  // link picker's Create note row). Answers the new note's id.
  //
  // On the phone an unnamed note opened this way is a draft: no file and no
  // row until its first character (useHistory ends a draft there), so New
  // note tapped and backed out of leaves nothing. The desktop's row arriving
  // in the sidebar is its answer to the click, so its note is real at once.
  const createNote = (folder = null, title = null, { open: openIt = true } = {}) => {
    const id = genNoteId();
    const firstBlockId = genBlockId();
    const name = title ? { title } : unnamed(folder);
    const newNote = {
      id,
      ...name,
      folder,
      content: { title: name.title, blocks: [{ id: firstBlockId, type: "p", text: "" }] },
      ...(isPhone && openIt && !title && { _draft: true }),
    };
    commitNoteData((prev) => ({ ...prev, [id]: newNote }));
    // A note made inside a folder (the row's New note, or New note from
    // its menu) must be seen to arrive: open the folder it lands in.
    if (folder) setExpanded((prev) => (prev[folder] ? prev : { ...prev, [folder]: true }));
    if (!openIt) return id;
    open(id);
    focusName();
    return id;
  };

  const focusName = () => {
    // Once: a name that has had the caret (⌘N hands it on), or a press
    // meanwhile, ends it. Focused after that, the name took the words typed
    // into the body.
    const end = (e) => {
      if (e.type === "focusin" && e.target !== titleRef.current) return;
      clearTimeout(timer);
      window.removeEventListener("pointerdown", end, true);
      window.removeEventListener("focusin", end, true);
    };
    const timer = setTimeout(() => {
      end({ type: "due" });
      titleRef.current?.focus();
    }, 50);
    window.addEventListener("pointerdown", end, true);
    window.addEventListener("focusin", end, true);
  };

  // The sidebar's wordmark: an empty draft with its name ready, the one
  // already open if there is one. Unlike New note's, it has no file and no
  // row until it is typed in.
  const startNote = () => {
    if (!noteDataRef.current[activeNote]?._draft) createDraftNote();
    focusName();
  };

  const deleteNote = (noteId) => {
    const note = noteDataRef.current[noteId];
    if (!note) return;
    commitNoteData((prev) => {
      const next = { ...prev };
      delete next[noteId];
      return next;
    });
    // Deleting the open note falls back to null; the draft-note flow takes over.
    if (activeNote === noteId) setActiveNote(null);
  };

  const duplicateNote = (noteId) => {
    const src = noteDataRef.current[noteId];
    // A note whose file cannot be read as text has no text here to copy.
    if (!src || src.unreadable) return;
    const id = genNoteId();
    // The same name: the write names the file by the one clash rule
    // (`Name-2`), and the name field, selected, is where it is changed.
    const dup = {
      ...src,
      id,
      title: src.title,
      autoName: undefined,
      content: {
        title: src.title,
        blocks: src.content.blocks.map((b) => ({ ...b, id: genBlockId() })),
      },
    };
    commitNoteData((prev) => ({ ...prev, [id]: dup }));
    open(id);
    return id;
  };

  // Commit a new title from the sidebar's inline rename input. Mirrors the
  // editor title's onInput commit (title + content.title updated together);
  // persistence downstream treats it exactly like an editor-title edit.
  const renameNote = (noteId, newTitle) => {
    const title = (newTitle ?? "").trim();
    const note = noteDataRef.current[noteId];
    if (!note || !title || (title === note.title && !isAutoNamed(note))) return;
    commitNoteData((prev) => {
      const next = { ...prev };
      const n = { ...next[noteId] };
      n.title = title;
      delete n.autoName;
      n.content = { ...n.content, title };
      next[noteId] = n;
      return next;
    });
  };

  // ── Folders ──
  // A folder path is `Parent/Child`; every path under a renamed or moved
  // folder moves with it, in the notes, the folder list and the expanded map.
  // Web only, where folders live in memory: the list as the last change left
  // it (several folders can move in one go), and the first free name in it,
  // `Name-2` on a clash, as the disk answers on the desktop.
  const foldersRef = useRef(customFolders);
  foldersRef.current = customFolders;
  const changeFolders = (change) => {
    foldersRef.current = change(foldersRef.current);
    setCustomFolders(change);
  };
  const freePath = (path, own = null) => {
    const known = [
      ...foldersRef.current,
      ...Object.values(noteDataRef.current).flatMap((n) => n.folder || []),
    ];
    const taken = (p) => known.some((f) => withinFolder(f, p) && !(own && withinFolder(f, own)));
    let free = path;
    for (let i = 2; taken(free); i++) free = `${path}-${i}`;
    return free;
  };
  const remapExpanded = (oldPath, newPath) => {
    const remap = remapFolderPath(oldPath, newPath);
    setExpanded((prev) => {
      const next = {};
      for (const [key, val] of Object.entries(prev)) next[remap(key)] = val;
      return next;
    });
  };

  // Answers with the path the folder ended up at (the disk's answer on the
  // desktop, the request on web), or null when nothing moved, so a caller can
  // reveal the row where it landed.
  const changeFolderPath = (oldPath, newPath) => {
    if (newPath === oldPath) return Promise.resolve(null);
    if (folderOps) {
      // The disk decides the final path (sanitised, de-duplicated); the notes'
      // folder fields and the folder list follow inside folderOps.rename.
      return folderOps
        .rename(oldPath, newPath)
        .then((finalPath) => {
          remapExpanded(oldPath, finalPath);
          return finalPath;
        })
        .catch((err) => {
          console.error("useNoteCrud: folder rename failed", err);
          onError?.(`“${baseName(oldPath)}” could not be moved or renamed on disk`);
          return null;
        });
    }
    newPath = freePath(newPath, oldPath);
    const remap = remapFolderPath(oldPath, newPath);
    commitNoteData((prev) => {
      const next = { ...prev };
      for (const [id, n] of Object.entries(next)) {
        if (n.folder && remap(n.folder) !== n.folder) next[id] = { ...n, folder: remap(n.folder) };
      }
      return next;
    });
    remapExpanded(oldPath, newPath);
    changeFolders((prev) => prev.map(remap));
    return Promise.resolve(newPath);
  };

  const renameFolder = (oldPath, newName) => {
    if (!newName) return;
    newName = newName.replace(/[/\\]/g, "-");
    if (!newName) return;
    const parts = oldPath.split("/");
    parts[parts.length - 1] = newName;
    changeFolderPath(oldPath, parts.join("/"));
  };

  // Drag a folder onto another folder, or onto the root (`null`). Location
  // only, never order; a folder cannot go into itself or its own subtree.
  // Answers with the folder's final path, or null when it did not move.
  const moveFolder = (folderPath, targetParent) => {
    const parent = targetParent || null;
    if (parent === parentFolder(folderPath)) return Promise.resolve(null);
    if (parent && withinFolder(parent, folderPath)) return Promise.resolve(null);
    const name = baseName(folderPath);
    return changeFolderPath(folderPath, parent ? `${parent}/${name}` : name);
  };

  const deleteFolder = (folderPath) => {
    const noteIds = Object.entries(noteDataRef.current)
      .filter(([, n]) => n.folder && withinFolder(n.folder, folderPath))
      .map(([id]) => id);

    if (noteIds.length > 0) {
      commitNoteData((prev) => {
        const next = { ...prev };
        for (const id of noteIds) delete next[id];
        return next;
      });
    }
    if (noteIds.includes(activeNote)) setActiveNote(null);
    if (folderOps) {
      // The directory goes once the notes have reached the Trash, and only if
      // nothing else is left in it; folderOps reports a kept folder itself.
      folderOps.remove(folderPath, { hasNotes: noteIds.length > 0 }).catch((err) => {
        console.error("useNoteCrud: folder removal failed", err);
        onError?.("Failed to remove the folder on disk");
      });
      return;
    }
    changeFolders((prev) => prev.filter((f) => !withinFolder(f, folderPath)));
  };

  // Makes the folder; answers with the path it got, or null when it could not be made.
  const makeFolder = async (path) => {
    if (folderOps) {
      return folderOps.create(path).catch((err) => {
        console.error("useNoteCrud: folder creation failed", err);
        onError?.("Failed to create the folder on disk");
        return null;
      });
    }
    const free = freePath(path);
    changeFolders((prev) => [...prev, free]);
    return free;
  };

  // A new folder named by the user, for the selection's New folder with….
  const createNamedFolder = (parent, name) => {
    const safe = name.replace(/[/\\]/g, "-");
    return makeFolder(parent ? `${parent}/${safe}` : safe);
  };

  // `parent` is a folder path for the folder menu's New folder, or null for the root.
  // (The header button passes its click event; anything but a string is root.)
  const createFolder = (parent = null) => {
    const parentPath = typeof parent === "string" ? parent : null;
    const base = parentPath ? `${parentPath}/Untitled Folder` : "Untitled Folder";
    makeFolder(base).then((path) => {
      if (!path) return;
      setExpanded((prev) => ({
        ...prev,
        ...(parentPath ? { [parentPath]: true } : {}),
        [path]: false,
      }));
      setTimeout(() => setRenamingFolder(path), 50);
    });
  };

  // Copy a folder beside itself as `Name (copy)`, everything in it included
  // and the notes' names kept, the way Finder duplicates a folder. Desktop:
  // one directory copy; the disk names it and the copied notes come back read
  // from it with ids of their own. Web: the same in memory. The copy appears
  // closed beside the original, whose parent is already open.
  const duplicateFolder = (folderPath) => {
    // The copy is only useful if it can be found: the parent is opened (it is
    // already, for the menu to have been reached, except at the root), the row
    // is marked and the tree scrolls it into view. The disk names it, so the
    // desktop marks it when the answer comes back.
    const landed = (path) => {
      const parent = parentFolder(path);
      if (parent) setExpanded((prev) => (prev[parent] ? prev : { ...prev, [parent]: true }));
      markNewFolder?.(path);
    };
    if (folderOps) {
      folderOps
        .duplicate(folderPath)
        .then(landed)
        .catch((err) => {
          console.error("useNoteCrud: folder duplicate failed", err);
          onError?.("Failed to duplicate the folder on disk");
        });
      return;
    }
    const target = freePath(`${folderPath} (copy)`);
    const remap = remapFolderPath(folderPath, target);
    const under = (p) => withinFolder(p, folderPath);
    changeFolders((prev) => [...prev, ...new Set([target, ...prev.filter(under).map(remap)])]);
    commitNoteData((prev) => {
      const next = { ...prev };
      for (const n of Object.values(prev)) {
        if (n._draft || !n.folder || !under(n.folder)) continue;
        const id = genNoteId();
        next[id] = {
          ...n,
          id,
          folder: remap(n.folder),
          content: {
            ...n.content,
            blocks: n.content.blocks.map((b) => ({ ...b, id: genBlockId() })),
          },
        };
      }
      return next;
    });
    landed(target);
  };

  const createDraftNote = () => {
    const id = genNoteId();
    const firstBlockId = genBlockId();
    const name = unnamed(null);
    const newNote = {
      id,
      ...name,
      folder: null,
      content: { title: name.title, blocks: [{ id: firstBlockId, type: "p", text: "" }] },
      _draft: true,
    };
    commitNoteData((prev) => ({ ...prev, [id]: newNote }));
    // Made because nothing is open, not because anyone asked: the phone
    // stays on whichever screen it shows.
    setActiveNote(id, { show: false });
    return id;
  };

  const discardDraft = (noteId) => {
    commitNoteData((prev) => {
      if (!prev[noteId]?._draft) return prev;
      const next = { ...prev };
      delete next[noteId];
      return next;
    });
  };

  return {
    createNote,
    startNote,
    deleteNote,
    duplicateNote,
    renameNote,
    renameFolder,
    moveFolder,
    deleteFolder,
    createFolder,
    createNamedFolder,
    duplicateFolder,
    createDraftNote,
    discardDraft,
  };
}
