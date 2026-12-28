import {
  type CSSProperties,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { useExitGhost } from "../hooks/useExitGhost";
import { useFocusTrap } from "../hooks/useFocusTrap";
import { useMenuPosition } from "../hooks/useMenuPosition";
import { useTheme } from "../hooks/useTheme";
import FolderGlyph from "./FolderGlyph";
import { ChevronDownIcon } from "./Icons";
import { type MenuAnchor, menuSurface } from "./Menu";
import PathTreeMenu from "./PathTreeMenu";

interface Props {
  /** Where the block menu that opened it stood. */
  anchor: MenuAnchor;
  /** The name offered, selected so that typing replaces it. */
  initialTitle: string;
  /** The open note's folder, null at the root: where the new one goes unless another is chosen. */
  sourceFolder: string | null;
  /** What the root is called: the storage location's name. */
  rootName: string;
  /** Makes the note; answers why it could not, or null once it has. */
  onCreate: (title: string, folder: string | null) => Promise<string | null>;
  onClose: () => void;
}

/**
 * Move to new note…: the new note's name, and where it goes. Enter creates,
 * Escape and a press outside leave everything as it was. A refusal is said
 * here, the name still in the field, since another name may be the answer.
 *
 * The folder opens the Move to… picker over this; chosen or not, the name is
 * as it was and has the keys again, so Enter creates. The choice is this
 * move's alone: the next starts from the open note's folder.
 */
export default function MoveToNotePopover({
  anchor,
  initialTitle,
  sourceFolder,
  rootName,
  onCreate,
  onClose,
}: Props) {
  const { theme } = useTheme();
  const panelRef = useRef<HTMLDivElement>(null);
  const fieldRef = useRef<HTMLInputElement>(null);
  const [title, setTitle] = useState(initialTitle);
  const [why, setWhy] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const folderRef = useRef<HTMLButtonElement>(null);
  const [chosen, setChosen] = useState<string | null | undefined>(undefined);
  const folder = chosen === undefined ? sourceFolder : chosen;
  const [picker, setPicker] = useState<DOMRect | null>(null);
  const [hovered, setHovered] = useState(false);
  const pickingRef = useRef(false);
  pickingRef.current = !!picker;
  const closePicker = useCallback(() => {
    // Before the picker goes, so that it does not hand focus to the folder.
    fieldRef.current?.focus({ preventScroll: true });
    setPicker(null);
  }, []);
  useExitGhost(panelRef);
  useFocusTrap(panelRef, true);
  const pos = useMenuPosition(panelRef, true, anchor, { align: "end", reflowKey: why });

  useLayoutEffect(() => {
    fieldRef.current?.focus({ preventScroll: true });
    fieldRef.current?.select();
  }, []);

  // Once it is being saved it can't be called off, only undone.
  const close = () => {
    if (!savingRef.current) onClose();
  };
  const closeRef = useRef(close);
  closeRef.current = close;
  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      // With the picker open a press is its own, or closes it alone.
      if (!pickingRef.current && !panelRef.current?.contains(e.target as Node)) closeRef.current();
    };
    document.addEventListener("pointerdown", onDown, true);
    return () => document.removeEventListener("pointerdown", onDown, true);
  }, []);

  const create = async () => {
    if (savingRef.current || !title.trim()) return;
    savingRef.current = true;
    setSaving(true);
    setWhy(null);
    const refused = await onCreate(title.trim(), folder);
    savingRef.current = false;
    // Moved: the caller has closed this.
    if (refused === null) return;
    setSaving(false);
    setWhy(refused);
    fieldRef.current?.focus({ preventScroll: true });
  };

  const button: CSSProperties = {
    height: 28,
    padding: "0 12px",
    borderRadius: 8,
    border: `1px solid ${theme.button.border}`,
    background: theme.button.bg,
    color: theme.TEXT.primary,
    fontSize: 12.5,
    fontWeight: 500,
    fontFamily: "inherit",
    cursor: "pointer",
  };
  const ready = !!title.trim() && !saving;

  const panel = createPortal(
    <div
      ref={panelRef}
      className="motion-pop"
      role="dialog"
      aria-label="Move to new note"
      data-testid="move-to-note"
      // The blocks it is about stay selected behind it.
      data-selection-surface=""
      onKeyDown={(e) => {
        // The picker's, from the press that opened it: it takes focus a frame later.
        if (pickingRef.current) return;
        // The keys are this surface's: the editor is an ancestor in React's tree.
        e.stopPropagation();
        if (e.nativeEvent.isComposing) return;
        if (e.key === "Escape") {
          e.preventDefault();
          close();
        } else if (e.key === "Enter" && e.target === fieldRef.current) {
          e.preventDefault();
          void create();
        }
      }}
      style={{
        ...menuSurface(theme),
        top: pos?.top ?? 0,
        left: pos?.left ?? 0,
        width: 280,
        boxSizing: "border-box",
        padding: 12,
        display: "flex",
        flexDirection: "column",
        gap: 8,
      }}
    >
      <div
        aria-hidden="true"
        style={{ fontSize: 12.5, fontWeight: 500, color: theme.TEXT.primary }}
      >
        Move to new note
      </div>
      <input
        ref={fieldRef}
        aria-label="Name"
        aria-describedby={why ? "move-to-note-why" : undefined}
        placeholder="Name"
        value={title}
        autoComplete="off"
        spellCheck={false}
        onChange={(e) => {
          setTitle(e.target.value);
          setWhy(null);
        }}
        style={{
          height: 32,
          boxSizing: "border-box",
          padding: "0 8px",
          border: `1px solid ${theme.BG.divider}`,
          borderRadius: 6,
          outline: "none",
          background: "transparent",
          color: theme.TEXT.primary,
          fontSize: 13.5,
          fontFamily: "inherit",
        }}
      />
      {why && (
        <div
          id="move-to-note-why"
          role="alert"
          style={{ fontSize: 12, lineHeight: "17px", color: theme.TEXT.primary }}
        >
          {why}
        </div>
      )}
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <div style={{ flex: 1, minWidth: 0, display: "flex" }}>
          <button
            ref={folderRef}
            type="button"
            className="press"
            data-testid="move-to-note-folder"
            aria-label={`Folder: ${folder ?? rootName}`}
            aria-haspopup="dialog"
            aria-expanded={!!picker}
            disabled={saving}
            onMouseEnter={() => setHovered(true)}
            onMouseLeave={() => setHovered(false)}
            onClick={(e) =>
              picker ? closePicker() : setPicker(e.currentTarget.getBoundingClientRect())
            }
            style={{
              minWidth: 0,
              height: 28,
              // Its glyph stands on the name's left edge; the ground reaches past it.
              marginLeft: -6,
              padding: "0 6px",
              display: "flex",
              alignItems: "center",
              gap: 6,
              border: "none",
              borderRadius: 6,
              background: picker || hovered ? theme.BG.hover : "transparent",
              color: theme.TEXT.secondary,
              fontSize: 12,
              fontFamily: "inherit",
              cursor: "pointer",
            }}
          >
            <FolderGlyph path={folder} size={14} />
            <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {folder ?? rootName}
            </span>
            <ChevronDownIcon size={12} />
          </button>
        </div>
        <button type="button" className="settings-button" onClick={close} style={button}>
          Cancel
        </button>
        <button
          type="button"
          className="settings-button"
          disabled={!ready}
          onClick={() => void create()}
          style={{
            ...button,
            fontWeight: 600,
            ...(ready ? null : { color: theme.TEXT.muted, cursor: "default" }),
          }}
        >
          Create
        </button>
      </div>
    </div>,
    document.body,
  );
  // Beside the panel, not in it: the panel stops every key that reaches it,
  // and the picker listens on the document.
  return (
    <>
      {panel}
      {picker && (
        <PathTreeMenu
          anchor={picker}
          scope=""
          initialExpanded={[]}
          activeNote={null}
          opener={folderRef.current}
          onClose={closePicker}
          pick={{
            label: "Create in",
            current: folder,
            rootName,
            onPick: (to) => {
              setChosen(to);
              setWhy(null);
            },
          }}
        />
      )}
    </>
  );
}
