import { type ComponentType, useState } from "react";
import { ChromeButton as ChromeButtonJsx } from "./EditorChrome";
import { isPhone } from "../utils/platform";
import { atScale } from "../utils/uiScale";
import { CloseIcon, MoreHorizontalIcon, RestoreIcon, TrashIcon } from "./Icons";
import Menu, { type MenuAnchor } from "./Menu";

// A .jsx component: its props are untyped to TypeScript.
const ChromeButton = ChromeButtonJsx as unknown as ComponentType<Record<string, unknown>>;

/**
 * A deleted note on screen (Recently Deleted's preview): one button in the
 * ···'s place, and its menu is what can be done with the note. On the desktop
 * the bin on the mode's tint; on the phone, where a bin reads as Delete, the
 * ··· itself, with Restore in words at the foot too (DeletedNoteBar). Restore puts it back and opens it, Delete permanently asks
 * first, Close goes back to the note that was open. A menu in the corner, not
 * a box in the middle: the note it is about stays readable.
 */
export default function DeletedNoteButton({
  onRestore,
  onPurge,
  onClose,
}: {
  onRestore: () => void;
  onPurge: () => void;
  onClose: () => void;
}) {
  const [menu, setMenu] = useState<{ anchor: MenuAnchor; keyboard: boolean } | null>(null);
  const hide = () => setMenu(null);
  return (
    <>
      <ChromeButton
        onClick={(e: React.MouseEvent<HTMLButtonElement>) => {
          const r = e.currentTarget.getBoundingClientRect();
          setMenu({
            anchor: { top: r.top, bottom: r.bottom, left: r.left, right: r.right },
            keyboard: e.detail === 0,
          });
        }}
        label={isPhone ? "Deleted note actions" : "Deleted note"}
        lit={!isPhone}
        active={!!menu}
        aria-haspopup="menu"
        aria-expanded={!!menu}
        data-testid="deleted-note-button"
      >
        {isPhone ? <MoreHorizontalIcon /> : <TrashIcon />}
      </ChromeButton>
      {menu && (
        <Menu
          label="Deleted note"
          idPrefix="deleted-note-item"
          testId="deleted-note-menu"
          anchor={menu.anchor}
          align="end"
          gapY={4}
          // Never wider than the screen, which at 200% on a phone is under 200.
          minWidth={`min(200px, ${atScale("100vw")} - 8px)`}
          wrapLabels
          maxWidth={`calc(${atScale("100vw")} - 8px)`}
          initialActive={menu.keyboard ? 0 : -1}
          onClose={hide}
          items={[
            {
              label: "Restore note",
              icon: <RestoreIcon />,
              action: () => {
                hide();
                onRestore();
              },
            },
            {
              label: "Delete permanently",
              icon: <TrashIcon />,
              danger: true,
              action: () => {
                hide();
                onPurge();
              },
            },
            {
              label: "Close",
              icon: <CloseIcon size={16} />,
              rule: true,
              action: () => {
                hide();
                onClose();
              },
            },
          ]}
        />
      )}
    </>
  );
}
